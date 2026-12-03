#!/usr/bin/env node
import { execFileSync, spawn } from "node:child_process";
import { closeSync, openSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import net from "node:net";
import { basename, join, resolve } from "node:path";

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const argv = process.argv.slice(2);
const value = (flag) => argv[argv.indexOf(flag) + 1];
const app = resolve(value("--app"));
const outFile = resolve(value("--out"));
const runDir = resolve(value("--run-dir"));
const config = JSON.parse(value("--config-json"));
const full = argv.includes("--full");
await mkdir(runDir, { recursive: true });

// Share the signing harness lock (loopback port 47412) so no other DogeWallet instance runs beside this one (single-instance).
async function acquireWalletLock() {
  for (let waited = 0; waited < 1800; waited += 5) {
    const server = net.createServer();
    const ok = await new Promise((done) => { server.once("error", () => done(false)); server.listen(47412, "127.0.0.1", () => done(true)); });
    if (ok) return server;
    await sleep(5000);
  }
  throw new Error("another DogeWallet harness run held lock port 47412 for 30 minutes");
}
const lock = await acquireWalletLock();

// Copy the app unmodified (ditto --noqtn drops quarantine), so its notarized signature stays valid.
const copyRoot = join(runDir, "app-copy");
const appCopy = join(copyRoot, basename(app));
await mkdir(copyRoot, { recursive: true });
execFileSync("ditto", ["--noqtn", app, appCopy], { stdio: "pipe" });
let executable = "nwjs";
try { executable = execFileSync("plutil", ["-extract", "CFBundleExecutable", "raw", join(appCopy, "Contents/Info.plist")], { encoding: "utf8" }).trim(); } catch {}
const binary = join(appCopy, "Contents/MacOS", executable);
const profile = join(runDir, "profile");

const BROADCAST_URL = /(?:sendrawtransaction|broadcast_tx|\/txs\/push|\/pushtx|\/send_tx)/i;
const BROADCAST_BODY = /"method"\s*:\s*"(?:broadcast_tx|sendrawtransaction|broadcast)"/i;

// Drive the app over --remote-debugging-pipe (the normal NW.js flavor never opens --remote-debugging-port).
class CDP {
  constructor() { this.id = 0; this.pending = new Map(); this.events = []; this.requests = new Map(); this.composes = []; this.session = null; this.buffer = ""; }
  bind(child) {
    this.out = child.stdio[3]; this.buffer = ""; this.session = null;
    for (const [, [, reject]] of this.pending) reject(new Error("app restarted"));
    this.pending.clear();
    child.stdio[4].setEncoding("utf8");
    child.stdio[4].on("data", (chunk) => {
      this.buffer += chunk; let i;
      while ((i = this.buffer.indexOf("\0")) >= 0) {
        const frame = this.buffer.slice(0, i); this.buffer = this.buffer.slice(i + 1);
        try { this.onMessage(JSON.parse(frame)); } catch (error) { this.events.push({ step, kind: "cdp.frame", text: error.message }); }
      }
    });
  }
  send(method, params = {}, timeoutMs = 30000) {
    const id = ++this.id;
    const frame = { id, method, params };
    if (this.session && !method.startsWith("Target.") && !method.startsWith("Browser.")) frame.sessionId = this.session;
    this.out.write(JSON.stringify(frame) + "\0");
    return new Promise((ok, fail) => {
      const timer = setTimeout(() => { this.pending.delete(id); fail(new Error(`CDP timeout: ${method}`)); }, timeoutMs);
      this.pending.set(id, [(message) => { clearTimeout(timer); message.error ? fail(new Error(message.error.message)) : ok(message.result); }, (error) => { clearTimeout(timer); fail(error); }]);
    });
  }
  async evaluate(expression) {
    const result = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result?.value;
  }
  async onMessage(message) {
    if (message.id && this.pending.has(message.id)) { const [ok] = this.pending.get(message.id); this.pending.delete(message.id); ok(message); return; }
    const p = message.params || {};
    if (message.method === "Runtime.consoleAPICalled" && ["error", "warning", "assert"].includes(p.type)) {
      this.events.push({ step, kind: `console.${p.type}`, text: p.args.map((x) => x.value ?? x.description ?? x.type).join(" ").slice(0, 600) });
    } else if (message.method === "Runtime.exceptionThrown") {
      const frames = (p.exceptionDetails.stackTrace?.callFrames || []).slice(0, 8).map((f) => `${f.functionName || "(anonymous)"}@${String(f.url).split("/").slice(-2).join("/")}:${f.lineNumber + 1}`);
      this.events.push({ step, kind: "exception", text: (p.exceptionDetails.exception?.description || p.exceptionDetails.text || "").slice(0, 600), url: p.exceptionDetails.url, line: p.exceptionDetails.lineNumber + 1, frames });
    } else if (message.method === "Log.entryAdded" && ["error", "warning"].includes(p.entry.level)) {
      this.events.push({ step, kind: `log.${p.entry.level}`, text: p.entry.text?.slice(0, 600), url: p.entry.url });
    } else if (message.method === "Network.requestWillBeSent") {
      this.requests.set(p.requestId, { step, url: p.request.url, method: p.request.method, body: p.request.postData || "" });
    } else if (message.method === "Network.responseReceived") {
      const request = this.requests.get(p.requestId); if (request) request.status = p.response.status;
      if (request && p.response.status >= 400) this.events.push({ step: request.step, kind: `http.${p.response.status}`, text: `${request.method} ${request.url}`, url: request.url });
    } else if (message.method === "Network.loadingFinished") {
      const request = this.requests.get(p.requestId);
      if (request && /"method"\s*:\s*"create_/.test(request.body)) {
        try {
          const body = await this.send("Network.getResponseBody", { requestId: p.requestId });
          let response = body.body; try { response = JSON.parse(response); } catch {}
          this.composes.push({ step: request.step, request: JSON.parse(request.body), response });
        } catch (error) { this.events.push({ step: request.step, kind: "response.read", text: error.message }); }
      }
    } else if (message.method === "Network.loadingFailed") {
      const request = this.requests.get(p.requestId);
      if (request) this.events.push({ step: request.step, kind: "network.failed", text: `${p.errorText} ${request.method} ${request.url}`, url: request.url });
    } else if (message.method === "Fetch.requestPaused") {
      const body = p.request.postData || "";
      const broadcast = BROADCAST_URL.test(p.request.url) || BROADCAST_BODY.test(body);
      this.send(broadcast ? "Fetch.failRequest" : "Fetch.continueRequest", broadcast ? { requestId: p.requestId, errorReason: "BlockedByClient" } : { requestId: p.requestId }).catch(() => {});
      if (broadcast) this.events.push({ step, kind: "broadcast.blocked", text: p.request.url });
    }
  }
}

let step = "launch";
const cdp = new CDP();
const pids = [], stoppedPids = [], exitedPids = new Set();
let child = null;
const stderrFds = [];

function launch() {
  const fd = openSync(join(runDir, `app-stderr-${pids.length + 1}.log`), "w"); stderrFds.push(fd);
  const started = spawn(binary, ["--remote-debugging-pipe", `--user-data-dir=${profile}`], { stdio: ["ignore", fd, fd, "pipe", "pipe"] });
  pids.push(started.pid);
  started.once("exit", () => exitedPids.add(started.pid));
  child = started; cdp.bind(started);
}

async function attach() {
  let target = null;
  for (let i = 0; i < 90 && !target; i += 1) {
    await sleep(1000);
    if (exitedPids.has(child.pid)) throw new Error("app exited before its page target appeared");
    try {
      const { targetInfos = [] } = await cdp.send("Target.getTargets", {}, 5000);
      target = targetInfos.find((x) => x.type === "page" && /index\.html/.test(x.url)) || null;
    } catch {}
  }
  if (!target) throw new Error("no index.html page target over the debugging pipe");
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  cdp.session = sessionId;
  await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] });
  await Promise.all([cdp.send("Runtime.enable"), cdp.send("Network.enable"), cdp.send("Log.enable")]);
  await cdp.send("Runtime.setAsyncCallStackDepth", { maxDepth: 8 }).catch(() => {});
  // Wait until the wallet script has defined its globals and the document finished loading.
  for (let i = 0; i < 60; i += 1) {
    const ready = await cdp.evaluate("typeof DW !== 'undefined' && typeof jQuery !== 'undefined' && document.readyState === 'complete'").catch(() => false);
    if (ready) return;
    await sleep(1000);
  }
  throw new Error("wallet page never finished loading (DW and jQuery undefined after 60 s)");
}

// Stop only the recorded pid: graceful Browser.close first (flushes localStorage), then SIGTERM, then SIGKILL.
async function stopApp() {
  const pid = child?.pid; if (!pid || stoppedPids.includes(pid)) return;
  const gone = () => exitedPids.has(pid);
  if (!gone()) { cdp.send("Browser.close", {}, 5000).catch(() => {}); for (let i = 0; i < 20 && !gone(); i += 1) await sleep(500); }
  if (!gone()) { try { process.kill(pid, "SIGTERM"); } catch {} for (let i = 0; i < 20 && !gone(); i += 1) await sleep(250); }
  if (!gone()) { try { process.kill(pid, "SIGKILL"); } catch {} for (let i = 0; i < 20 && !gone(); i += 1) await sleep(100); }
  stoppedPids.push(pid);
}

// Read on-screen evidence by return value only (dialog titles, main panel heading and size).
const PROBE = `(() => {
  const t = (e) => (e ? e.textContent.replace(/\\s+/g, ' ').trim().slice(0, 120) : null);
  const dialogs = [...document.querySelectorAll('.modal')].filter((e) => getComputedStyle(e).display !== 'none').map((e) => t(e.querySelector('.modal-title, .bootstrap-dialog-title'))).filter(Boolean);
  const main = document.querySelector('#main-content-panel');
  return { dialogs, mainHead: main ? t(main.querySelector('h1,h2,h3,h4,.panel-heading,thead')) : null, mainChars: main ? main.textContent.replace(/\\s+/g, ' ').trim().length : 0 };
})()`;

const pages = [];
const composeSteps = [];
let payload;
try {
  async function runStep(name, expression, wait = 2500, marker = null) {
    step = name; const before = cdp.events.length; let returned = null, thrown = null, probe = null;
    try { if (expression) returned = await cdp.evaluate(expression); } catch (error) { thrown = error.message; }
    await sleep(wait);
    const visible = await cdp.evaluate(`(() => [...document.querySelectorAll('#transaction-status,.alert-danger,.has-error .help-block')].filter(e => e.offsetParent !== null).map(e => e.textContent.replace(/\\s+/g,' ').trim()).filter(Boolean).join(' | ').slice(0,800))()`).catch((error) => `probe failed: ${error.message}`);
    try { probe = await cdp.evaluate(PROBE); } catch (error) { probe = { error: error.message }; }
    if (marker && probe && !probe.error) probe.markerPresent = await cdp.evaluate(`!!document.querySelector(${JSON.stringify(`#main-content-panel ${marker}`)})`).catch(() => null);
    return { name, returned, thrown, visible, probe, events: cdp.events.slice(before) };
  }
  const click = (id) => `(() => { const e = document.querySelector(${JSON.stringify(id)}); if (!e) return 'missing'; e.click(); return 'clicked'; })()`;
  const close = `(() => { try { BootstrapDialog.closeAll(); } catch {} $('.modal').modal('hide'); return 'closed'; })()`;

  // First launch: accept the license, create a throwaway wallet, add the public watch-only address; then restart,
  // because NW.js keeps Node globals across a page reload and the reference sweep restarts here too.
  launch(); await attach();
  await runStep("setup:first-run", null, 6000);
  await runStep("setup:license", `(() => { const c=$('#dialog-license-agreement-checkbox'); if(c.length){c.prop('checked',true); $('.dialog-license-agreement .btn-success').trigger('click');} return c.length; })()`, 2500);
  const setup = await runStep("setup:watch", `(() => { ls.setItem('donateAgreementAccept',1); try{BootstrapDialog.closeAll();}catch{} if(!ss.getItem('wallet')) createWallet(); if(!(DW.WALLET_ADDRESSES||[]).some(x=>x.address===${JSON.stringify(config.watchAddress)})) addWalletAddress(1,${JSON.stringify(config.watchAddress)},'Release Check Watch Address',3,null); setWalletAddress(${JSON.stringify(config.watchAddress)},true); return DW.WALLET_ADDRESS; })()`, 4000);
  if (setup.thrown || setup.returned !== config.watchAddress) throw new Error(`watch-only setup failed: ${setup.thrown || setup.returned}`);
  await stopApp(); await sleep(2000);
  launch(); await attach();
  const selected = await runStep("setup:relaunch", `(() => DW.WALLET_ADDRESS)()`, 10000);
  if (selected.returned !== config.watchAddress) throw new Error(`relaunch did not keep the watch-only address: ${selected.thrown || selected.returned}`);

  // Each page must load its own content: wait for an element from that page file (html/<page>.html), then check it stayed.
  const PAGE_MARKERS = { balances: "#balances-searchbox", history: ".history-container", exchange: "#markets", dispensers: "#dispensers-lists", betting: "#bounty-amount", settings: "#settings-form" };
  for (const [id, marker] of Object.entries(PAGE_MARKERS)) {
    const show = `(async () => { const e = document.querySelector(${JSON.stringify(`#${id}`)}); if (!e) return "missing"; e.click(); for (let i = 0; i < 80; i += 1) { if (document.querySelector(${JSON.stringify(`#main-content-panel ${marker}`)})) return "shown after " + i * 250 + " ms"; await new Promise((r) => setTimeout(r, 250)); } return "missing page content ${marker} after 20 s"; })()`;
    pages.push({ ...(await runStep(`page:${id}`, show, 5000, marker)), marker });
  }
  const menuIds = await cdp.evaluate(`(() => [...document.querySelectorAll('#actions-dropdown + .dropdown-menu a[id], #address-dropdown + .dropdown-menu a[id]')].map(x=>x.id))()`);
  for (const id of menuIds) { pages.push(await runStep(`menu:${id}`, click(`#${id}`), 3500)); await runStep(`close:${id}`, close, 800); }

  const setVal = (id, value) => `(() => { const e=$('#${id}'); if(!e.length)return 'missing #${id}'; e.val(${JSON.stringify(value)}).trigger('change').trigger('keyup'); return 'set'; })()`;
  const setSel = (id, value) => `(() => { const e=$('#${id}'); if(!e.length)return 'missing #${id}'; if(!e.find('option[value="${value}"]').length)e.append($('<option>').val(${JSON.stringify(value)}).text(${JSON.stringify(value)})); e.val(${JSON.stringify(value)}).trigger('change'); try{e.selectpicker('refresh');}catch{} return 'set'; })()`;
  const mpmaReady = `new Promise((done) => { let n = 0; const t = setInterval(() => { if (DW.MPMA_VALID || ++n > 80) { clearInterval(t); done(DW.MPMA_VALID ? "valid" : "invalid: the app never validated the Multi Send list"); } }, 250); })`;
  // Retry a compose once after a pause when an app-owned lookup was rate limited (HTTP 429) and nothing composed.
  async function compose(name, opener, fills, attempt = 1) {
    const composedBefore = cdp.composes.length;
    const open = await runStep(`compose:${name}:open`, opener, 3000);
    const filled = [];
    for (let i = 0; i < fills.length; i += 1) filled.push(await runStep(`compose:${name}:fill${i}`, fills[i], 300));
    const result = await runStep(`compose:${name}:submit`, `(() => { if(typeof updateTransactionSize!=='function') return 'missing updateTransactionSize'; updateTransactionSize(); return 'submitted for unsigned compose'; })()`, 9000);
    const fillProblem = filled.find((x) => x.thrown || /^(?:missing|invalid)/.test(String(x.returned)));
    if (fillProblem && !result.thrown) result.thrown = `${fillProblem.name}: ${fillProblem.thrown || fillProblem.returned}`;
    const rateLimited = [open, ...filled, result].some((x) => x.events.some((e) => e.kind === "http.429"));
    const composed = cdp.composes.slice(composedBefore).some((x) => x.step === `compose:${name}:submit` && typeof x.response?.result === "string");
    await runStep(`compose:${name}:close`, close, 500);
    if (rateLimited && !composed && attempt === 1) { await sleep(20000); return compose(name, opener, fills, 2); }
    composeSteps.push({ ...result, attempts: attempt, rateLimited });
  }
  const destination = config.destinationAddress;
  await compose("send", click("#action-send"), [setVal("destination-address", destination), setSel("token-name-select", "TIAGO"), setVal("amount", "1")]);
  await compose("multi-send", click("#action-send"), [click("#send-button-multiple a"), setVal("send-list", `${destination},TIAGO,1\n${destination},GABRIELA,1`), mpmaReady]);
  await compose("new-token", click("#action-asset-create"), [setVal("token-name", `A${100000000000000000n + BigInt(Date.now())}`), setVal("token-amount", "10"), setVal("token-description", "release check")]);
  await compose("description", click("#action-asset-description"), [setVal("token-name", "TIAGO"), setVal("token-description", "release check")]);
  await compose("supply", click("#action-asset-supply"), [setVal("token-name", "TIAGO"), setVal("amount", "1")]);
  await compose("lock", click("#action-asset-lock"), [setVal("token-name", "TIAGO")]);
  await compose("transfer", click("#action-asset-transfer"), [setVal("token-name", "TIAGO"), setVal("destination-address", destination)]);
  await compose("broadcast", click("#action-broadcast-message"), [setVal("broadcast-message", "release check")]);
  await compose("dispenser", click("#action-dispenser"), [setSel("token-name-select", "TIAGO"), setVal("escrow-amount", "10"), setVal("give-amount", "1"), setVal("doge-amount", "10")]);
  await compose("destroy", click("#action-asset-destroy"), [setSel("token-name-select", "TIAGO"), setVal("amount", "1")]);
  await compose("dividend", click("#action-dividend"), [setVal("token-name", "TIAGO"), setSel("token-name-select", "XDP"), setVal("amount", "0.001")]);
  await compose("dex-order", `(() => { DW.DIALOG_DATA={market:'TIAGO/XDP',type:'sell',get_asset:'XDP',give_asset:'TIAGO',get_amount:'1',give_amount:'1'}; dialogOrder(); return 'opened'; })()`, []);

  // Multi Send needs the source public key, which a watch-only address does not have; the row above records
  // how the app handles that. This row supplies the public key of a known on-chain address to prove the MPMA compose path.
  if (config.mpmaSource) {
    const src = config.mpmaSource;
    const swap = await runStep("setup:mpma-source", `(() => { addWalletAddress(1, ${JSON.stringify(src.address)}, "Release Check MPMA Source", 3, null); const original = window.__releaseCheckGetPublicKey || getPublicKey; window.__releaseCheckGetPublicKey = original; window.getPublicKey = function (network, address) { return address === ${JSON.stringify(src.address)} ? ${JSON.stringify(src.pubkey)} : original(network, address); }; setWalletAddress(${JSON.stringify(src.address)}, true); return DW.WALLET_ADDRESS; })()`, 8000);
    if (swap.thrown || swap.returned !== src.address) composeSteps.push({ ...swap, name: "compose:multi-send-pubkey:submit", thrown: `source switch failed: ${swap.thrown || swap.returned}` });
    else await compose("multi-send-pubkey", click("#action-send"), [click("#send-button-multiple a"), setVal("send-list", config.mpmaDestinations.map((address, i) => `${address},XDP,${i + 1}`).join("\n")), mpmaReady]);
  }

  let offlineProof = [];
  if (full) {
    const unsigned = cdp.composes.map((x) => x.response?.result).filter((x) => typeof x === "string" && /^[0-9a-f]+$/i.test(x));
    offlineProof = await cdp.evaluate(`(() => {
      const rows=[]; const key=new bitcore.PrivateKey(undefined,bitcore.Networks.dogelivenet); const address=key.toAddress(bitcore.Networks.dogelivenet); const script=bitcore.Script.buildPublicKeyHashOut(address);
      ${JSON.stringify(unsigned)}.forEach((hex,n)=>{ const original=new bitcore.Transaction(hex); const outSum=original.outputs.reduce((a,o)=>a+o.satoshis,0); const tx=new bitcore.Transaction(); const txid=(n+1).toString(16).padStart(64,'0'); tx.from({txId:txid,outputIndex:0,address:address.toString(),script:script.toHex(),satoshis:outSum+5000000}); original.outputs.forEach(o=>tx.addOutput(new bitcore.Transaction.Output({script:o.script,satoshis:o.satoshis}))); tx.fee(5000000).sign(key); rows.push({signed:tx.uncheckedSerialize(),prevouts:[{script:script.toHex(),value:outSum+5000000}]}); }); return rows;
    })()`);
  }
  payload = { ok: true, appCopy, profile, pids, pages, composeSteps, events: cdp.events, requests: [...cdp.requests.values()], composes: cdp.composes, offlineProof };
} catch (error) {
  payload = { ok: false, error: error.stack || error.message, appCopy, profile, pids, pages, composeSteps, events: cdp.events, composes: cdp.composes };
  process.exitCode = 1;
} finally {
  await stopApp();
  payload.stoppedPids = stoppedPids;
  payload.processExited = pids.every((pid) => exitedPids.has(pid));
  await writeFile(outFile, JSON.stringify(payload, null, 2) + "\n");
  for (const fd of stderrFds) closeSync(fd);
  process.exit();
}
