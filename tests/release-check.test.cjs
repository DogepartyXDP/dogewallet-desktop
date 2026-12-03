const test = require("node:test");
const assert = require("node:assert/strict");
const { mkdtemp, readFile, writeFile } = require("node:fs/promises");
const { createHash } = require("node:crypto");
const { join } = require("node:path");
const { tmpdir } = require("node:os");

let lib, validator;
test.before(async () => {
  [lib, validator] = await Promise.all([import("../release-check/lib.mjs"), import("../release-check/validate.mjs")]);
});

test("parseArgs accepts quick and full options and resolves paths", () => {
  const quick = lib.parseArgs(["--app", "build/DogeWallet.app"], "/repo");
  assert.equal(quick.app, "/repo/build/DogeWallet.app");
  assert.equal(quick.full, false);
  const full = lib.parseArgs(["--app", "/a.app", "--previous", "old.app", "--assets", "dist", "--profile", "profile", "--full"], "/repo");
  assert.equal(full.full, true);
  assert.equal(full.previous, "/repo/old.app");
  assert.equal(full.assets, "/repo/dist");
});

test("parseArgs rejects missing app, unknown flags, and non-app paths", () => {
  assert.throws(() => lib.parseArgs([], "/repo"), /--app is required/);
  assert.throws(() => lib.parseArgs(["--wat"], "/repo"), /unknown option/);
  assert.throws(() => lib.parseArgs(["--app", "thing.zip"], "/repo"), /\.app bundle/);
});

test("reportMarkdown renders stage status, details, and overall failure", () => {
  const md = lib.reportMarkdown({ startedAt: "a", finishedAt: "b", app: "/x.app", full: false }, [
    lib.makeResult("unit", "PASS", "ok", ["7 passed"]),
    lib.makeResult("pages", "FAIL", "bad | page", ["console error"]),
    lib.makeResult("testnet", "SKIP", "quick"),
  ]);
  assert.match(md, /Overall: \*\*FAIL\*\*/);
  assert.match(md, /\| pages \| \*\*FAIL\*\* \| bad \\\| page \|/);
  assert.match(md, /- console error/);
});

test("compareSigningResults requires exact deterministic bytes and matching profile", () => {
  const base = { meta: { fixturesSha256: "same" }, addresses: { checks: { ok: true } }, profile: { ok: true }, cases: {
    tx: { status: "ok", deterministic: true, sha256: "abc", verify: { ok: true } },
  } };
  assert.equal(lib.compareSigningResults(base, structuredClone(base)).ok, true);
  const changed = structuredClone(base); changed.cases.tx.sha256 = "def";
  assert.deepEqual(lib.compareSigningResults(base, changed).failures, ["tx: deterministic bytes differ"]);
  changed.cases.tx.sha256 = "abc"; changed.profile.ok = false;
  assert.match(lib.compareSigningResults(base, changed).failures[0], /old-wallet profile/);
});

test("compareSigningResults accepts valid randomized message signatures", () => {
  const make = () => ({ meta: { fixturesSha256: "x" }, addresses: { checks: { ok: true } }, cases: {
    msg: { fn: "signMessage", status: "ok", deterministic: false, verify: { ok: true }, verify2: true },
  } });
  assert.equal(lib.compareSigningResults(make(), make()).ok, true);
});

test("compareSigningResults accepts the legacy prefix only on the previous build", () => {
  const make = (verify, verify2, verify2Prefix) => ({ meta: { fixturesSha256: "x" }, addresses: { checks: { ok: true } }, cases: {
    msg: { fn: "signMessage", status: "ok", deterministic: false, verify, verify2, verify2Prefix },
  } });
  const doge = make({ ok: true }, true, "dogecoin");
  const legacy = make({ ok: false, legacyBitcoinPrefix: true }, false, "bitcoin-legacy");
  const accepted = lib.compareSigningResults(legacy, doge);
  assert.equal(accepted.ok, true);
  assert.match(accepted.notes[0], /expected change/);
  assert.match(lib.compareSigningResults(doge, legacy).failures[0], /candidate message signature/);
  assert.match(lib.compareSigningResults(make({ ok: false }, false, null), doge).failures[0], /previous message signature/);
});

test("compareSigningResults tolerates only identical failures in both builds", () => {
  const make = (error) => ({ meta: { fixturesSha256: "x" }, addresses: { checks: { ok: true } }, cases: { tx: { status: "error/error", error } } });
  const same = lib.compareSigningResults(make("bad keys"), make("bad keys"));
  assert.equal(same.ok, true);
  assert.match(same.notes[0], /fails identically/);
  assert.equal(lib.compareSigningResults(make("bad keys"), make("other")).ok, false);
  const ok = make(); ok.cases.tx = { status: "ok", deterministic: true, sha256: "a", verify: { ok: true } };
  assert.equal(lib.compareSigningResults(ok, make("bad keys")).ok, false);
});

test("signing harness verifies Dogecoin messages and re-signs only its app copy", async () => {
  const source = await readFile(join(__dirname, "signing-harness/harness.mjs"), "utf8");
  assert.match(source, /Dogecoin Signed Message:\\n/);
  assert.match(source, /const ok = under\('Dogecoin Signed Message:\\n'\)/);
  assert.match(source, /'xattr'.*com\.apple\.quarantine/);
  assert.match(source, /'codesign'.*'--force'.*'--deep'.*'--sign'.*'-'/);
});

test("checksum parser accepts standard formats and rejects unsafe or duplicate names", () => {
  const parsed = lib.parseChecksumFile(`${"a".repeat(64)}  file.dmg\n${"b".repeat(64)} *other.zip\n`);
  assert.equal(parsed.get("file.dmg"), "a".repeat(64));
  assert.throws(() => lib.parseChecksumFile(`${"a".repeat(64)}  ../bad\n`), /unsafe/);
  assert.throws(() => lib.parseChecksumFile(`${"a".repeat(64)}  x\n${"b".repeat(64)}  x\n`), /duplicate/);
});

test("verifyChecksums checks content and complete file coverage", async () => {
  const dir = await mkdtemp(join(tmpdir(), "dogewallet-release-check-"));
  await writeFile(join(dir, "asset.dmg"), "asset");
  const digest = createHash("sha256").update("asset").digest("hex");
  await writeFile(join(dir, "checksums.txt"), `${digest}  asset.dmg\n`);
  assert.deepEqual(await lib.verifyChecksums(dir), { ok: true, problems: [], checked: 1 });
  await writeFile(join(dir, "extra.zip"), "extra");
  assert.deepEqual((await lib.verifyChecksums(dir)).problems, ["unlisted file: extra.zip"]);
  await writeFile(join(dir, "asset.dmg"), "changed");
  assert.match((await lib.verifyChecksums(dir)).problems.join(";"), /checksum mismatch: asset.dmg/);
});

test("extractVersionEvidence checks package, plist, installer define, and release docs", () => {
  const evidence = lib.extractVersionEvidence({ packageText: '{"version":"1.2.3"}', plistVersion: "1.2.3", issTexts: [{ name: "a.iss", text: '#define AppVersion "1.2.3"' }], changelogText: "Version 1.2.3 - Today", releaseNotesText: "# Release 1.2.3" });
  assert.equal(evidence.ok, true);
  const mismatch = lib.extractVersionEvidence({ packageText: '{"version":"1.2.3"}', plistVersion: "1.2.4", changelogText: "Version 1.2.3" });
  assert.deepEqual(mismatch.problems, ["Info.plist: expected 1.2.3, got 1.2.4"]);
});

test("classifyComposeResponse distinguishes success, address data skips, and API defects", () => {
  assert.equal(lib.classifyComposeResponse({ result: "00ff" }).status, "PASS");
  assert.equal(lib.classifyComposeResponse({ error: { message: "insufficient balance" } }).status, "SKIP");
  assert.equal(lib.classifyComposeResponse({ error: { message: "unsupported operand type" } }).status, "FAIL");
  assert.equal(lib.classifyComposeResponse({ result: "00ff" }, "Error: invalid amount").status, "FAIL");
  assert.equal(lib.classifyComposeResponse(null).status, "FAIL");
});

test("classifyWatchOnlyMultiSend requires a local refusal with no compose request", () => {
  const refusal = "Watch-only addresses cannot send. Select an address whose private key is stored in this wallet.";
  assert.equal(lib.classifyWatchOnlyMultiSend(0, refusal).status, "PASS");
  assert.equal(lib.classifyWatchOnlyMultiSend(1, refusal).status, "FAIL");
  assert.equal(lib.classifyWatchOnlyMultiSend(0, "Unable to obtain the source address public key required for Multi Send.").status, "FAIL");
  assert.equal(lib.classifyWatchOnlyMultiSend(0, "").status, "FAIL");
  assert.equal(lib.classifyWatchOnlyMultiSend(0, refusal, "missing #send-list").status, "FAIL");
});

test("transaction policy helper enforces signatures, dust, OP_RETURN, and relay fee", () => {
  const good = { bytes: 200, fee: 100000, inputs: [{ pushOnly: true, scriptSigBytes: 107, consensus: true, standard: true }], outputs: [{ type: "p2pkh", value: 1000000, scriptBytes: 25 }, { type: "nulldata", value: 0, scriptBytes: 40 }] };
  assert.equal(lib.validateTransactionPolicy(good).ok, true);
  const bad = structuredClone(good); bad.fee = 0; bad.inputs[0].pushOnly = false; bad.outputs[1].scriptBytes = 84;
  const checked = lib.validateTransactionPolicy(bad);
  assert.equal(checked.ok, false);
  assert.match(checked.problems.join(";"), /push-only.*OP_RETURN.*relay minimum/);
});

test("signed transaction validator executes the interpreter and rejects a wrong prevout", () => {
  const bitcore = require("bitcore-lib");
  const key = new bitcore.PrivateKey(Buffer.from("11".repeat(32), "hex"));
  const other = new bitcore.PrivateKey(Buffer.from("22".repeat(32), "hex"));
  const address = key.toAddress();
  const script = bitcore.Script.buildPublicKeyHashOut(address).toHex();
  const tx = new bitcore.Transaction()
    .from({ txId: "33".repeat(32), outputIndex: 0, address: address.toString(), script, satoshis: 100000000 })
    .to(address, 94000000)
    .fee(6000000)
    .sign(key);
  const hex = tx.uncheckedSerialize();
  assert.equal(validator.validateSignedTransaction(hex, [{ script, value: 100000000 }]).ok, true);
  const wrong = bitcore.Script.buildPublicKeyHashOut(other.toAddress()).toHex();
  const rejected = validator.validateSignedTransaction(hex, [{ script: wrong, value: 100000000 }]);
  assert.equal(rejected.ok, false);
  assert.match(rejected.problems.join(";"), /consensus/);
});

test("DMG selection expects exactly the osx64 and osxarm64 DMGs", async () => {
  const lib = await import('../release-check/lib.mjs');
  const ok = lib.selectDmgs(['DogeWallet.osx64.dmg', 'DogeWallet.osxarm64.dmg', 'checksums.txt'], 'DogeWallet');
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.selected.map((d) => d.kind), ['osx64', 'osxarm64']);
  assert.deepEqual(ok.selected.map((d) => d.name), ['DogeWallet.osx64.dmg', 'DogeWallet.osxarm64.dmg']);
});

test("DMG selection fails and names a missing osxarm64 DMG", async () => {
  const lib = await import('../release-check/lib.mjs');
  const only = lib.selectDmgs(['DogeWallet.osx64.dmg'], 'DogeWallet');
  assert.equal(only.ok, false);
  assert.deepEqual(only.problems, ['missing DogeWallet.osxarm64.dmg']);
  assert.deepEqual(lib.selectDmgs(['DogeWallet.osxarm64.dmg'], 'DogeWallet').problems, ['missing DogeWallet.osx64.dmg']);
  assert.equal(lib.selectDmgs([], 'DogeWallet').problems.length, 2);
});

test("DMG selection fails on an extra or misnamed DMG", async () => {
  const lib = await import('../release-check/lib.mjs');
  const extra = lib.selectDmgs(['DogeWallet.osx64.dmg', 'DogeWallet.osxarm64.dmg', 'Other.dmg'], 'DogeWallet');
  assert.equal(extra.ok, false);
  assert.deepEqual(extra.problems, ['unexpected DMG Other.dmg']);
  assert.equal(lib.selectDmgs(['DogeWallet.dmg', 'DogeWallet.osxarm64.dmg'], 'DogeWallet').ok, false);
});

test("DMG architecture rule wants universal for osx64 and arm64 only for osxarm64", async () => {
  const lib = await import('../release-check/lib.mjs');
  assert.equal(lib.checkDmgArchs('osx64', 'x86_64 arm64\n').ok, true);
  assert.equal(lib.checkDmgArchs('osx64', 'arm64 x86_64').ok, true);
  assert.equal(lib.checkDmgArchs('osx64', 'arm64').ok, false);
  assert.equal(lib.checkDmgArchs('osx64', 'x86_64').ok, false);
  assert.equal(lib.checkDmgArchs('osxarm64', 'arm64\n').ok, true);
  assert.equal(lib.checkDmgArchs('osxarm64', 'x86_64 arm64').ok, false);
  assert.equal(lib.checkDmgArchs('osxarm64', '').ok, false);
  assert.deepEqual(lib.parseLipoArchs('x86_64 arm64\n'), ['x86_64', 'arm64']);
});
