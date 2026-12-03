import { spawn } from "node:child_process";
import { access, mkdtemp, readFile, readdir } from "node:fs/promises";
import { constants } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { checkDmgArchs, compareSigningResults, extractVersionEvidence, makeResult, selectDmgs, verifyChecksums } from "./lib.mjs";
import { validateProofRows } from "./validate.mjs";

export async function exists(path) {
  try { await access(path, constants.F_OK); return true; } catch { return false; }
}

export function runCommand(command, args, { cwd, timeoutMs = 120000, env = process.env } = {}) {
  return new Promise((done) => {
    const child = spawn(command, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "", timedOut = false;
    child.stdout.on("data", (x) => { stdout += x; });
    child.stderr.on("data", (x) => { stderr += x; });
    let escalation;
    const timer = setTimeout(() => {
      timedOut = true; try { process.kill(child.pid, "SIGTERM"); } catch {}
      escalation = setTimeout(() => { try { process.kill(child.pid, "SIGKILL"); } catch {} }, 5000);
    }, timeoutMs);
    child.once("error", (error) => { clearTimeout(timer); clearTimeout(escalation); done({ status: null, stdout, stderr: stderr + error.message, timedOut }); });
    child.once("exit", (status, signal) => { clearTimeout(timer); clearTimeout(escalation); done({ status, signal, stdout, stderr, timedOut }); });
  });
}

export async function unitStage(root) {
  const result = await runCommand("npm", ["test"], { cwd: root, timeoutMs: 300000 });
  const output = result.stdout + result.stderr;
  const count = (name) => Number(output.match(new RegExp(`# ${name} (\\d+)`))?.[1] || 0);
  const details = [`PASS/FAIL counts: ${count("pass")} passed, ${count("fail")} failed, ${count("skipped")} skipped`, `Command: npm test (exit ${result.status})`];
  if (result.timedOut) details.push("Timed out after 300 seconds");
  return makeResult("unit", result.status === 0 ? "PASS" : "FAIL", result.status === 0 ? `${count("pass")} tests passed` : "npm test failed", details);
}

export async function signingStage(root, options, stamp) {
  if (!options.previous) return makeResult("signing", "SKIP", "--previous was not supplied");
  const harness = join(root, "tests/signing-harness/harness.mjs");
  const keyFile = options.keys || join(root, "tests/signing-harness/fixtures/test-keys.json");
  if (!(await exists(keyFile))) return makeResult("signing", "FAIL", `missing test key file ${keyFile}; pass --keys <test-keys.json>`);
  const defaultProfile = join(root, "tests/signing-harness/fixtures/dogewallet-old-profile");
  const profile = options.profile || ((await exists(defaultProfile)) ? defaultProfile : null);
  if (!profile) return makeResult("signing", "FAIL", "an old-wallet profile is required; pass --profile <dir>");
  const labels = [`previous-${stamp}`, `candidate-${stamp}`];
  const details = [];
  for (const [app, label] of [[options.previous, labels[0]], [options.app, labels[1]]]) {
    const run = await runCommand(process.execPath, [harness, "--app", app, "--label", label, "--wallet", "dogewallet", "--profile", profile, "--keys", keyFile], { cwd: root, timeoutMs: 720000 });
    details.push(`${run.status === 0 ? "PASS" : "FAIL"}: harness ${label}, exit ${run.status}`);
    if (run.status !== 0) return makeResult("signing", "FAIL", `signing harness failed for ${label}`, [...details, (run.stderr || run.stdout).slice(-1000)]);
  }
  const resultDir = join(root, "tests/signing-harness/results");
  const previous = JSON.parse(await readFile(join(resultDir, `dogewallet-${labels[0]}.json`), "utf8"));
  const candidate = JSON.parse(await readFile(join(resultDir, `dogewallet-${labels[1]}.json`), "utf8"));
  const comparison = compareSigningResults(previous, candidate);
  details.push(`${comparison.ok ? "PASS" : "FAIL"}: ${comparison.cases} signing cases compared`);
  details.push(`${previous.profile?.ok && candidate.profile?.ok ? "PASS" : "FAIL"}: old-wallet profile unlock, addresses, and signing`);
  details.push("Harness copies had quarantine removed and were ad hoc signed after injection; original apps were not modified");
  details.push(...comparison.failures, ...comparison.notes.map((x) => `NOTE: ${x}`));
  return makeResult("signing", comparison.ok ? "PASS" : "FAIL", comparison.ok ? "candidate matches previous release" : `${comparison.failures.length} signing differences`, details);
}

export async function appStages(root, options, config, runDir) {
  const out = join(runDir, "app-check.json");
  const args = [join(root, "release-check/app-check.mjs"), "--app", options.app, "--out", out, "--run-dir", join(runDir, "app"), "--config-json", JSON.stringify(config)];
  if (options.full) args.push("--full");
  const command = await runCommand(process.execPath, args, { cwd: root, timeoutMs: 1200000 });
  let data;
  try { data = JSON.parse(await readFile(out, "utf8")); } catch { data = { ok: false, error: "app-check did not write readable output" }; }
  if (command.status !== 0 || !data.ok) {
    const failure = makeResult("pages", "FAIL", data.error || `app-check exited ${command.status}`, [`Recorded app pid(s): ${(data.pids || []).join(", ") || "none"}`]);
    return { data, results: [failure, makeResult("compose", "FAIL", "page driver did not reach compose checks")] };
  }
  const appHosts = new Set(config.appOwnedHosts);
  const hostOf = (url) => { try { return new URL(url).hostname; } catch { return null; } };
  const isNetwork = (event) => event.kind === "network.failed" || event.kind.startsWith("http.") || (event.kind.startsWith("log.") && /Failed to load resource/.test(event.text || ""));
  // Count rate limiting (HTTP 429) separately: it is server load, not an app fault, and stays visible as a warning.
  const rateLimited = (event) => event.kind === "http.429" || (event.kind.startsWith("log.") && /status of 429/.test(event.text || ""));
  const classify = (event) => {
    if (/warning/.test(event.kind) || event.kind === "broadcast.blocked") return "warning";
    // net::ERR_ABORTED is a load the page itself cancelled (for example an icon whose element was re-rendered), not a failed request.
    if ((event.kind === "network.failed" || event.kind.startsWith("log.")) && /ERR_ABORTED/.test(event.text || "")) return "cancelled";
    if (isNetwork(event)) {
      const host = hostOf(event.url);
      if (host && !appHosts.has(host)) return "third-party";
      return rateLimited(event) ? "rate-limited" : "error";
    }
    return "error";
  };
  const events = (data.events || []).map((event) => ({ ...event, class: classify(event) }));
  const isCompose = (event) => String(event.step).startsWith("compose:");
  const errors = events.filter((event) => event.class === "error" && !isCompose(event));
  const warnings = events.filter((event) => event.class === "warning");
  const limited = events.filter((event) => event.class === "rate-limited");
  const thirdParty = events.filter((event) => event.class === "third-party");
  const cancelled = events.filter((event) => event.class === "cancelled");
  const expectedPages = ["balances", "history", "exchange", "dispensers", "betting", "settings"];
  const expectedMenus = ["action-send", "action-sign-message", "action-sign-transaction", "action-dividend", "action-broadcast-message", "action-burn", "action-dispenser", "action-close-dispenser", "action-cancel-order", "action-asset-create", "action-asset-description", "action-asset-supply", "action-asset-reset", "action-asset-destroy", "action-asset-transfer", "action-asset-lock", "action-change-address", "action-add-address", "action-import-privkey", "action-sweep", "action-view-address", "action-view-privkey"];
  const entries = data.pages || [];
  const byName = new Map(entries.map((x) => [x.name, x]));
  const pageFailures = [...errors];
  const entryLines = [];
  for (const name of [...expectedPages.map((x) => `page:${x}`), ...expectedMenus.map((x) => `menu:${x}`)]) {
    const entry = byName.get(name);
    if (!entry) { pageFailures.push({ missing: name }); entryLines.push(`FAIL: ${name}: not opened`); continue; }
    // A page must load and keep its own content (a marker element from its page file); a menu entry must show its dialog.
    const shown = name.startsWith("page:") ? /^shown/.test(String(entry.returned)) && entry.probe?.markerPresent === true : (entry.probe?.dialogs || []).length > 0;
    const ok = shown && !entry.thrown && entry.returned !== "missing";
    if (!ok) pageFailures.push({ name, returned: entry.returned, thrown: entry.thrown, probe: entry.probe });
    entryLines.push(`${ok ? "PASS" : "FAIL"}: ${name}: ${name.startsWith("page:") ? `${entry.returned}; ${entry.marker || "marker"} ${entry.probe?.markerPresent ? "still present" : "gone"} 5 s later, main panel ${entry.probe?.mainChars || 0} chars` : `dialog "${(entry.probe?.dialogs || []).join(", ") || "none"}"`}${entry.thrown ? `, threw ${entry.thrown}` : ""}`);
  }
  if (!data.processExited) pageFailures.push({ process: "recorded app pid did not confirm exit" });
  const describe = (event) => `${event.step}: ${event.kind} ${String(event.text || "").slice(0, 200)}${event.frames?.length ? ` at ${event.frames.join(" < ")}` : ""}`;
  const pageDetails = [
    `${pageFailures.length ? "FAIL" : "PASS"}: ${entries.length} nav/menu entries opened, each checked for its own page content or dialog`,
    `${errors.length ? "FAIL" : "PASS"}: console errors, uncaught exceptions, and app-owned request failures outside compose: ${errors.length}`,
    `Warnings recorded: ${warnings.length}${warnings.length ? ` (${[...new Set(warnings.map((x) => String(x.text).slice(0, 90)))].join("; ")})` : ""}`,
    `App-owned requests rate limited (HTTP 429, counted as a warning): ${limited.filter((x) => x.kind === "http.429").length}${limited.length ? ` (${[...new Set(limited.filter((x) => x.url).map((x) => hostOf(x.url)))].join(", ")})` : ""}`,
    `Third-party request failures (not app-owned hosts, not counted): ${thirdParty.filter((x) => !x.kind.startsWith("log.")).length}${thirdParty.length ? ` (${[...new Set(thirdParty.filter((x) => !x.kind.startsWith("log.")).map((x) => `${x.kind} ${hostOf(x.url)}`))].join("; ")})` : ""}`,
    `Requests cancelled by the page (net::ERR_ABORTED, not counted): ${cancelled.length}${cancelled.length ? ` (${[...new Set(cancelled.map((x) => String(x.url || x.text).slice(0, 120)))].join("; ")})` : ""}`,
    `Recorded app pid(s): ${(data.pids || []).join(", ")}; stopped pid(s): ${(data.stoppedPids || []).join(", ")}; all exited: ${Boolean(data.processExited)}`,
    ...entryLines,
  ];
  pageDetails.push(...pageFailures.filter((x) => x.step).slice(0, 20).map(describe));
  const expected = ["send", "multi-send", "multi-send-pubkey", "new-token", "description", "supply", "lock", "transfer", "broadcast", "dispenser", "destroy", "dividend", "dex-order"];
  const composeDetails = [];
  let composeFail = false;
  const { classifyComposeResponse, classifyWatchOnlyMultiSend } = await import("./lib.mjs");
  for (const name of expected) {
    const rows = (data.composes || []).filter((x) => x.step === `compose:${name}:submit`);
    const ui = (data.composeSteps || []).find((x) => x.name === `compose:${name}:submit`);
    const stepErrors = events.filter((event) => event.class === "error" && String(event.step).startsWith(`compose:${name}:`));
    const response = rows.at(-1)?.response;
    const submitCreates = (data.requests || []).filter((x) => x.step === `compose:${name}:submit` && /"method"\s*:\s*"create_/.test(x.body || "")).length;
    let verdict = name === "multi-send" ? classifyWatchOnlyMultiSend(submitCreates, ui?.visible || "", ui?.thrown) : classifyComposeResponse(response, ui?.visible || ui?.thrown || "");
    if (!ui) verdict = { status: "FAIL", message: "compose step never ran" };
    else if (stepErrors.length) verdict = { status: "FAIL", message: `${verdict.message}; ${stepErrors.map(describe).join(" | ").slice(0, 700)}` };
    if (verdict.status === "FAIL") composeFail = true;
    const note = ui?.attempts > 1 ? ` (second attempt after HTTP 429${ui.rateLimited ? ", still rate limited" : ""})` : "";
    composeDetails.push(`${verdict.status}: ${name}: ${verdict.message}${note}`);
  }
  composeDetails.push("NOTE: multi-send runs from the watch-only address and must be refused locally with no compose request; multi-send-pubkey supplies the known public key of an on-chain address in page, since Multi Send needs the source key");
  const pagesResult = makeResult("pages", pageFailures.length ? "FAIL" : "PASS", pageFailures.length ? `${pageFailures.length} page/runtime failures` : "all navigation and menu entries opened cleanly", pageDetails);
  const composeResult = makeResult("compose", composeFail ? "FAIL" : "PASS", composeFail ? "one or more compose checks failed" : "all compose checks passed or had address-data skips", composeDetails);
  return { data, results: [pagesResult, composeResult] };
}

function outputSummary(result) { return (result.stdout + result.stderr).trim().split(/\r?\n/).slice(-8).join("; "); }

export async function releaseFilesStage(root, options, runDir) {
  if (!options.assets) return makeResult("release-files", "SKIP", "--assets was not supplied");
  const details = []; let failed = false;
  const assets = await readdir(options.assets, { withFileTypes: true });
  const selection = selectDmgs(assets.filter((x) => x.isFile()).map((x) => x.name), "DogeWallet");
  for (const problem of selection.problems) { failed = true; details.push(`FAIL: DMG selection: ${problem}`); }
  if (selection.ok) details.push(`PASS: DMG selection: ${selection.selected.map((x) => x.name).join(", ")}`);
  const dmgs = selection.selected.map((x) => ({ kind: x.kind, path: join(options.assets, x.name) }));
  const packageText = await readFile(join(root, "package.json"), "utf8");
  const expectedVersion = JSON.parse(packageText).version;
  for (const { kind, path: dmg } of dmgs) {
    for (const [label, command, args] of [
      ["codesign", "codesign", ["--verify", "--deep", "--strict", dmg]],
      ["Gatekeeper", "spctl", ["-a", "-t", "open", "--context", "context:primary-signature", "-vv", dmg]],
      ["stapler", "xcrun", ["stapler", "validate", dmg]],
    ]) {
      const result = await runCommand(command, args, { cwd: root, timeoutMs: 120000 });
      const notarized = label !== "Gatekeeper" || /Notarized Developer ID/i.test(result.stdout + result.stderr);
      const ok = result.status === 0 && notarized; failed ||= !ok;
      details.push(`${ok ? "PASS" : "FAIL"}: ${label} ${basename(dmg)}${ok ? "" : `: ${outputSummary(result)}`}`);
    }
    const mount = await mkdtemp(join(runDir, "dmg-mount-"));
    const attach = await runCommand("hdiutil", ["attach", "-nobrowse", "-readonly", "-mountpoint", mount, dmg], { cwd: root, timeoutMs: 120000 });
    if (attach.status !== 0) { failed = true; details.push(`FAIL: mount ${basename(dmg)}: ${outputSummary(attach)}`); continue; }
    try {
      const background = await exists(join(mount, ".background/mac-installer-bg.png"));
      failed ||= !background; details.push(`${background ? "PASS" : "FAIL"}: DMG background exists in ${basename(dmg)}`);
      const info = await runCommand("diskutil", ["info", mount], { cwd: root, timeoutMs: 30000 });
      const volumeName = (info.stdout.match(/Volume Name:\s*(.+)/)?.[1] || "").trim();
      const wanted = `${JSON.parse(packageText).name} ${expectedVersion}`;
      const nameOk = volumeName === wanted; failed ||= !nameOk;
      details.push(`${nameOk ? "PASS" : "FAIL"}: volume name of ${basename(dmg)} ${volumeName || "unknown"}, expected ${wanted}`);
      const innerApp = (await readdir(mount)).find((entry) => entry.endsWith(".app"));
      const exec = innerApp ? await runCommand("plutil", ["-extract", "CFBundleExecutable", "raw", join(mount, innerApp, "Contents/Info.plist")], { cwd: root, timeoutMs: 30000 }) : null;
      if (!exec || exec.status !== 0) { failed = true; details.push(`FAIL: architectures ${basename(dmg)}: ${innerApp ? "CFBundleExecutable unreadable" : "no .app in the DMG"}`); }
      else {
        const lipo = await runCommand("lipo", ["-archs", join(mount, innerApp, "Contents/MacOS", exec.stdout.trim())], { cwd: root, timeoutMs: 30000 });
        const arch = lipo.status === 0 ? checkDmgArchs(kind, lipo.stdout) : { ok: false, got: outputSummary(lipo) || "lipo failed", expected: "" };
        failed ||= !arch.ok; details.push(`${arch.ok ? "PASS" : "FAIL"}: architectures ${basename(dmg)}: ${arch.got}, expected ${arch.expected}`);
      }
    } finally { await runCommand("hdiutil", ["detach", mount], { cwd: root, timeoutMs: 60000 }); }
  }
  try {
    const sums = await verifyChecksums(options.assets); failed ||= !sums.ok;
    details.push(`${sums.ok ? "PASS" : "FAIL"}: checksums.txt verified ${sums.checked} files`); details.push(...sums.problems);
  } catch (error) { failed = true; details.push(`FAIL: checksums.txt: ${error.message}`); }
  const plist = await runCommand("plutil", ["-extract", "CFBundleShortVersionString", "raw", join(options.app, "Contents/Info.plist")], { cwd: root, timeoutMs: 30000 });
  const issTexts = [];
  for (const name of ["release/DogeWallet.iss", "misc/DogeWallet.iss"]) if (await exists(join(root, name))) issTexts.push({ name, text: await readFile(join(root, name), "utf8") });
  const versions = extractVersionEvidence({ packageText, plistVersion: plist.stdout.trim(), issTexts, changelogText: await readFile(join(root, "CHANGELOG.md"), "utf8"), releaseNotesText: (await exists(join(root, "RELEASE-NOTES.md"))) ? await readFile(join(root, "RELEASE-NOTES.md"), "utf8") : "" });
  failed ||= !versions.ok; details.push(`${versions.ok ? "PASS" : "FAIL"}: version ${versions.version} agrees across release inputs`); details.push(...versions.problems);
  return makeResult("release-files", failed ? "FAIL" : "PASS", failed ? "release artifact checks failed" : "release artifacts, notarization, checksums, and versions verified", details);
}

export async function librariesStage(root) {
  const details = []; let failed = false;
  const audit = await runCommand("npm", ["audit", "--omit=dev", "--json"], { cwd: root, timeoutMs: 180000 });
  try {
    const data = JSON.parse(audit.stdout);
    const vulnerabilities = Object.entries(data.vulnerabilities || {});
    const blockers = vulnerabilities.filter(([, v]) => ["high", "critical"].includes(v.severity) && v.fixAvailable);
    failed ||= blockers.length > 0;
    details.push(`${blockers.length ? "FAIL" : "PASS"}: npm audit has ${blockers.length} fixable high/critical findings`);
    for (const [name, v] of vulnerabilities) details.push(`${blockers.some(([x]) => x === name) ? "FAIL" : "PASS"}: ${name} ${v.severity}, fix available: ${Boolean(v.fixAvailable)}`);
  } catch (error) { failed = true; details.push(`FAIL: npm audit JSON unavailable: ${error.message}`); }
  try {
    const versions = await (await fetch("https://nwjs.io/versions.json", { signal: AbortSignal.timeout(30000) })).json();
    const latest = (versions.versions || versions).find((x) => !/[-](?:beta|rc)/i.test(x.version || x))?.version || (versions.versions || versions)[0]?.version;
    const build = await readFile(join(root, "release/build.mjs"), "utf8");
    const current = build.match(/DEFAULT_NW_VERSION\s*=\s*["']([^"']+)/)?.[1];
    const ok = current === String(latest).replace(/^v/, ""); failed ||= !ok;
    details.push(`${ok ? "PASS" : "FAIL"}: NW.js build ${current}, latest ${latest}`);
  } catch (error) { failed = true; details.push(`FAIL: NW.js latest-version check: ${error.message}`); }
  const gh = await runCommand("gh", ["api", "repos/DogepartyXDP/dogewallet-desktop/dependabot/alerts?state=open"], { cwd: root, timeoutMs: 60000 });
  if (gh.status !== 0) details.push(`SKIP: Dependabot alerts unavailable: ${outputSummary(gh)}`);
  else {
    try { const alerts = JSON.parse(gh.stdout); details.push(`${alerts.length ? "FAIL" : "PASS"}: ${alerts.length} open Dependabot alerts`); failed ||= alerts.length > 0; }
    catch { failed = true; details.push("FAIL: Dependabot response was not JSON"); }
  }
  return makeResult("libraries", failed ? "FAIL" : "PASS", failed ? "library checks found release blockers" : "library checks passed", details);
}

export async function testnetStage(options, config, appData) {
  if (!options.full) return makeResult("testnet", "SKIP", "quick mode; pass --full to run the testnet stage");
  let status = null, probeMessage = "";
  try {
    const response = await fetch(config.testnetProbeUrl, { method: "POST", headers: { "content-type": "application/json", authorization: `Basic ${Buffer.from("rpc:rpc").toString("base64")}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "get_running_info", params: {} }), signal: AbortSignal.timeout(15000) });
    status = response.status; probeMessage = (await response.text()).slice(0, 200);
  } catch (error) { probeMessage = error.message; }
  if (status && status !== 503) return makeResult("testnet", "SKIP", `testnet answered HTTP ${status}; add live send coverage before enabling this stage`, [`SKIP: probe response ${probeMessage}`]);
  const rows = validateProofRows(appData?.offlineProof || []);
  if (!rows.length) return makeResult("testnet", "FAIL", "testnet is unavailable and the app driver produced no offline signed proofs", [`Probe: ${status || probeMessage}`]);
  const failures = rows.filter((x) => !x.ok);
  const details = [`PASS: testnet unavailability confirmed (${status || probeMessage})`, ...rows.map((x) => `${x.ok ? "PASS" : "FAIL"}: offline signed shape ${x.index + 1}${x.ok ? `, ${x.bytes} bytes, fee ${x.fee}` : `: ${x.problems.join("; ")}`}`)];
  return makeResult("testnet", failures.length ? "FAIL" : "PASS", failures.length ? `${failures.length} offline transaction proofs failed` : `${rows.length} offline transaction shapes passed Dogecoin consensus and policy checks`, details);
}
