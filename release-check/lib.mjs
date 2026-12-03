import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, readdir, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";

export const STATUSES = new Set(["PASS", "FAIL", "SKIP"]);
export const POLICY = Object.freeze({
  minRelayPerKB: 100000,
  softDust: 1000000,
  hardDust: 100000,
  maxScriptSig: 1650,
  maxOpReturnScript: 83,
  maxStandardBytes: 100000,
});

export function parseArgs(argv, cwd = process.cwd()) {
  const out = { full: false, profile: null, assets: null, previous: null, keys: null };
  const valued = new Set(["--app", "--previous", "--assets", "--profile", "--keys", "--config"]);
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === "--full") { out.full = true; continue; }
    if (!valued.has(flag)) throw new Error(`unknown option ${flag}`);
    const value = argv[++i];
    if (!value || value.startsWith("--")) throw new Error(`missing value for ${flag}`);
    out[flag.slice(2)] = resolve(cwd, value);
  }
  if (!out.app) throw new Error("--app is required");
  if (!isAbsolute(out.app) || !out.app.endsWith(".app")) throw new Error("--app must resolve to a .app bundle");
  out.config ||= resolve(cwd, "release-check/config.json");
  return out;
}

export function makeResult(stage, status, summary, details = []) {
  if (!STATUSES.has(status)) throw new Error(`invalid result status ${status}`);
  return { stage, status, summary, details: details.map(String) };
}

export function reportMarkdown(meta, results) {
  const failures = results.filter((r) => r.status === "FAIL").length;
  const lines = [
    "# DogeWallet release check",
    "",
    `- Started: ${meta.startedAt}`,
    `- Finished: ${meta.finishedAt}`,
    `- App: \`${meta.app}\``,
    `- Mode: ${meta.full ? "full" : "quick"}`,
    `- Overall: **${failures ? "FAIL" : "PASS"}**`,
    "",
    "| Stage | Result | Summary |",
    "|---|---|---|",
  ];
  for (const row of results) lines.push(`| ${escapeCell(row.stage)} | **${row.status}** | ${escapeCell(row.summary)} |`);
  for (const row of results) {
    lines.push("", `## ${row.stage}: ${row.status}`, "", row.summary);
    if (row.details.length) lines.push("", ...row.details.map((x) => `- ${x}`));
  }
  return lines.join("\n") + "\n";
}

function escapeCell(value) {
  return String(value).replaceAll("|", "\\|").replaceAll("\n", " ");
}

// Compare previous (a) and candidate (b) harness results; notes carry known, accepted differences.
export function compareSigningResults(a, b) {
  const failures = [], notes = [];
  if (a?.meta?.fixturesSha256 !== b?.meta?.fixturesSha256) failures.push("fixture hashes differ");
  const ids = new Set([...Object.keys(a?.cases || {}), ...Object.keys(b?.cases || {})]);
  for (const id of ids) {
    const x = a?.cases?.[id], y = b?.cases?.[id];
    if (!x || !y) { failures.push(`${id}: missing result`); continue; }
    if (x.status !== "ok" || y.status !== "ok") {
      // Match compare.mjs: the same failure in both builds is not a regression, but stays visible.
      const why = (c) => `${c.error || ""} ${String(c.console?.[0] || "").split("\n")[0]}`.replace(/chrome-extension:\/\/[a-z]+/g, "ext").trim();
      if (x.status === y.status && why(x) === why(y)) notes.push(`${id}: fails identically in both builds (${x.status}: ${why(y).slice(0, 200)})`);
      else failures.push(`${id}: status ${x.status}/${y.status}${y.error ? `: ${String(y.error).slice(0, 160)}` : ""}`);
      continue;
    }
    if (x.fn === "signMessage" || y.fn === "signMessage") {
      // The candidate must verify under the Dogecoin prefix on both passes; builds before 0.10.0 used the Bitcoin prefix (#17).
      const candidateOk = y.verify?.ok === true && y.verify2 === true;
      const previousPrefix = x.verify?.ok && x.verify2 ? "dogecoin" : (x.verify?.legacyBitcoinPrefix && x.verify2Prefix === "bitcoin-legacy" ? "bitcoin-legacy" : null);
      if (!candidateOk) failures.push(`${id}: candidate message signature does not verify under the Dogecoin prefix`);
      else if (!previousPrefix) failures.push(`${id}: previous message signature does not verify under either prefix`);
      else if (previousPrefix === "bitcoin-legacy") notes.push(`${id}: expected change (#17): previous signs under the Bitcoin prefix, candidate under the Dogecoin prefix`);
      continue;
    }
    if (x.deterministic || y.deterministic) {
      if (!(x.deterministic && y.deterministic && x.sha256 === y.sha256)) failures.push(`${id}: deterministic bytes differ`);
    } else if (!(x.verify?.ok && y.verify?.ok && x.skeleton === y.skeleton)) {
      failures.push(`${id}: randomized result is invalid or structurally different`);
    }
  }
  const addresses = (result) => JSON.stringify({
    checks: result?.addresses?.checks,
    hd: result?.addresses?.hdP2pkhMainnet,
    book: result?.addresses?.bookSha256,
    imported: result?.addresses?.importedKeyAddresses,
  });
  if (addresses(a) !== addresses(b)) failures.push("derived addresses differ");
  for (const [label, result] of [["previous", a], ["new", b]]) if (result?.profile && !result.profile.ok) failures.push(`${label} old-wallet profile failed`);
  return { ok: failures.length === 0, failures, notes, cases: ids.size };
}

export function parseChecksumFile(text) {
  const entries = new Map();
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const match = raw.match(/^([0-9a-fA-F]{64})\s+\*?(.+)$/);
    if (!match) throw new Error(`invalid checksum line: ${raw}`);
    const name = match[2].trim().replace(/^\.\//, "");
    if (name.includes("..") || isAbsolute(name)) throw new Error(`unsafe checksum path: ${name}`);
    if (entries.has(name)) throw new Error(`duplicate checksum path: ${name}`);
    entries.set(name, match[1].toLowerCase());
  }
  return entries;
}

export async function sha256File(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

// List top-level, non-hidden release files, the same set release/checksums.sh hashes.
async function releaseFiles(root) {
  const entries = await readdir(root, { withFileTypes: true });
  return entries.filter((entry) => entry.isFile() && !entry.name.startsWith(".") && !UNHASHED.has(entry.name)).map((entry) => entry.name);
}
// Skip the release notes (the GitHub release body, copied in after checksums.sh runs).
const UNHASHED = new Set(["RELEASE-NOTES.md"]);

export async function verifyChecksums(root, checksumName = "checksums.txt") {
  const entries = parseChecksumFile(await readFile(resolve(root, checksumName), "utf8"));
  const actualFiles = (await releaseFiles(root)).filter((x) => x !== checksumName).sort();
  const listedFiles = [...entries.keys()].sort();
  const problems = [];
  for (const file of actualFiles) if (!entries.has(file)) problems.push(`unlisted file: ${file}`);
  for (const file of listedFiles) {
    const target = resolve(root, file);
    if (relative(root, target).startsWith("..")) { problems.push(`unsafe path: ${file}`); continue; }
    try {
      if (!(await stat(target)).isFile()) { problems.push(`not a file: ${file}`); continue; }
      const actual = await sha256File(target);
      if (actual !== entries.get(file)) problems.push(`checksum mismatch: ${file}`);
    } catch { problems.push(`missing file: ${file}`); }
  }
  return { ok: problems.length === 0, problems, checked: listedFiles.length };
}

export function extractVersionEvidence({ packageText, plistVersion, issTexts = [], changelogText = "", releaseNotesText = "" }) {
  const version = JSON.parse(packageText).version;
  const evidence = [{ source: "package.json", version }, { source: "Info.plist", version: String(plistVersion).trim() }];
  issTexts.forEach(({ name, text }) => {
    const match = text.match(/^\s*#define\s+AppVersion\s+["']?([^"'\s]+)["']?/m);
    if (match) evidence.push({ source: name, version: match[1] });
  });
  for (const [source, text] of [["CHANGELOG.md", changelogText], ["RELEASE-NOTES.md", releaseNotesText]]) {
    if (!text) continue;
    const top = text.split(/\r?\n/).slice(0, 20).join("\n");
    const match = top.match(/(?:^|\s)(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)(?:\s|$)/);
    evidence.push({ source, version: match?.[1] || null });
  }
  const problems = evidence.filter((x) => x.version !== version).map((x) => `${x.source}: expected ${version}, got ${x.version || "no version near top"}`);
  return { version, evidence, ok: problems.length === 0, problems };
}

export function classifyComposeResponse(response, visibleError = "") {
  const visibleProblem = /error|invalid|unable|failed|must|cannot/i.test(visibleError) ? visibleError : "";
  if (typeof response?.result === "string" && /^[0-9a-f]+$/i.test(response.result) && !visibleProblem) return { status: "PASS", message: `${response.result.length / 2} unsigned bytes` };
  const message = String(visibleProblem || response?.error?.message || response?.error || "no compose response");
  const ownData = /insufficient|balance|not (?:the )?owner|no spendable|zero dividend|too late|unknown asset|address.*(?:fund|utxo)|asset.*(?:owned|exist)|quantity.*available/i;
  return ownData.test(message) ? { status: "SKIP", message } : { status: "FAIL", message };
}

// Multi Send from a watch-only address has no source public key, so the app must refuse locally (no compose request).
export function classifyWatchOnlyMultiSend(submitRequests, visibleError = "", thrown = null) {
  if (thrown) return { status: "FAIL", message: `driver step failed before the refusal could be read: ${thrown}` };
  if (submitRequests > 0) return { status: "FAIL", message: `app sent ${submitRequests} compose request(s) from a watch-only address; expected a local refusal` };
  if (/watch-only addresses cannot send/i.test(visibleError)) return { status: "PASS", message: `refused locally with no compose request (${visibleError})` };
  return { status: "FAIL", message: `expected the watch-only refusal, saw: ${visibleError || "no visible status"}` };
}

export function validateTransactionPolicy(tx) {
  const problems = [];
  if (tx.version !== undefined && (tx.version < 1 || tx.version > 2)) problems.push("unsupported transaction version");
  if (tx.bytes >= POLICY.maxStandardBytes) problems.push("transaction too large");
  let softDust = 0;
  tx.inputs.forEach((input, i) => {
    if (!input.pushOnly) problems.push(`input ${i} scriptSig is not push-only`);
    if (input.scriptSigBytes > POLICY.maxScriptSig) problems.push(`input ${i} scriptSig is too large`);
    if (input.consensus !== true) problems.push(`input ${i} fails consensus`);
    if (input.standard !== true) problems.push(`input ${i} fails standardness`);
  });
  let dataOutputs = 0;
  tx.outputs.forEach((output, i) => {
    if (output.type === "nonstandard") problems.push(`output ${i} is nonstandard`);
    if (output.type === "multisig" && output.standardShape === false) problems.push(`output ${i} has a nonstandard multisig shape`);
    if (output.type === "nulldata") dataOutputs += 1;
    if (output.type === "nulldata" && output.scriptBytes > POLICY.maxOpReturnScript) problems.push(`output ${i} OP_RETURN is too large`);
    if (output.type !== "nulldata" && output.value < POLICY.hardDust) problems.push(`output ${i} is below hard dust`);
    else if (output.type !== "nulldata" && output.value < POLICY.softDust) softDust += 1;
  });
  if (dataOutputs > 1) problems.push("transaction has multiple OP_RETURN outputs");
  const minRelayFee = Math.floor(POLICY.minRelayPerKB * tx.bytes / 1000) + softDust * POLICY.softDust;
  if (tx.fee < minRelayFee) problems.push(`fee ${tx.fee} is below relay minimum ${minRelayFee}`);
  return { ok: problems.length === 0, problems, minRelayFee };
}

export const DMG_KINDS = Object.freeze(["osx64", "osxarm64"]);

export function expectedDmgNames(appName) {
  return { osx64: `${appName}.osx64.dmg`, osxarm64: `${appName}.osxarm64.dmg` };
}

// Select the two release DMGs by exact name; any missing or other .dmg is a problem.
export function selectDmgs(files, appName) {
  const wanted = expectedDmgNames(appName);
  const dmgs = files.filter((name) => name.toLowerCase().endsWith(".dmg"));
  const selected = [];
  const problems = [];
  for (const kind of DMG_KINDS) {
    if (dmgs.includes(wanted[kind])) selected.push({ kind, name: wanted[kind] });
    else problems.push(`missing ${wanted[kind]}`);
  }
  for (const name of dmgs) if (!Object.values(wanted).includes(name)) problems.push(`unexpected DMG ${name}`);
  return { ok: !problems.length, selected, problems };
}

export function parseLipoArchs(output) {
  return String(output || "").trim().split(/\s+/).filter(Boolean);
}

// Require x86_64 + arm64 for the universal DMG and exactly arm64 for the Apple Silicon DMG.
export function checkDmgArchs(kind, archs) {
  const list = Array.isArray(archs) ? archs : parseLipoArchs(archs);
  const got = [...list].sort().join(" ");
  const want = kind === "osx64" ? "arm64 x86_64" : "arm64";
  return { ok: got === want, got: list.join(" ") || "none", expected: kind === "osx64" ? "x86_64 arm64" : "arm64" };
}
