#!/usr/bin/env node
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import process from "node:process";
import { makeResult, parseArgs, reportMarkdown } from "./lib.mjs";
import { appStages, librariesStage, releaseFilesStage, signingStage, testnetStage, unitStage } from "./stages.mjs";

const root = resolve(new URL("..", import.meta.url).pathname);
let options;
try { options = parseArgs(process.argv.slice(2), root); }
catch (error) {
  console.error(`Error: ${error.message}`);
  console.error("Usage: npm run release-check -- --app <built .app> [--previous <old .app> --profile <old profile> --keys <test-keys.json>] [--assets <dir>] [--full]");
  process.exit(2);
}
const startedAt = new Date().toISOString();
const stamp = startedAt.replace(/[:.]/g, "-");
const runDir = join(root, "tmp/release-check", stamp);
await mkdir(runDir, { recursive: true });
const reportPath = join(runDir, "REPORT.md");
const config = JSON.parse(await readFile(options.config, "utf8"));
const results = [];

async function stage(name, work) {
  process.stdout.write(`[release-check] ${name}\n`);
  try {
    const value = await work();
    if (Array.isArray(value)) results.push(...value);
    else if (Array.isArray(value?.results)) results.push(...value.results);
    else results.push(value);
    return value;
  } catch (error) {
    if (name === "pages/compose") {
      results.push(makeResult("pages", "FAIL", error.message, [String(error.stack || error)]));
      results.push(makeResult("compose", "FAIL", "page driver did not reach compose checks"));
    } else results.push(makeResult(name, "FAIL", error.message, [String(error.stack || error)]));
    return null;
  }
}

await stage("unit", () => unitStage(root));
await stage("signing", () => signingStage(root, options, stamp));
const app = await stage("pages/compose", () => appStages(root, options, config, runDir));
await stage("release-files", () => releaseFilesStage(root, options, runDir));
await stage("libraries", () => librariesStage(root));
await stage("testnet", () => testnetStage(options, config, app?.data));

const finishedAt = new Date().toISOString();
await writeFile(reportPath, reportMarkdown({ startedAt, finishedAt, app: options.app, full: options.full }, results));
const failures = results.filter((result) => result.status === "FAIL");
console.log(`[release-check] report: ${reportPath}`);
console.log(`[release-check] ${failures.length ? `FAIL (${failures.length} checks)` : "PASS"}`);
process.exitCode = failures.length ? 1 : 0;
