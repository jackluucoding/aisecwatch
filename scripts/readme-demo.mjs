#!/usr/bin/env node
/**
 * Rewrites the demo block of README.md from a real run of the check on examples/demo, so no
 * number in the README is typed by hand. Run from the repository root: node scripts/readme-demo.mjs
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const START = "<!-- demo:start -->";
const END = "<!-- demo:end -->";
const ROWS = 8;

const out = join(mkdtempSync(join(tmpdir(), "aisecwatch-demo-")), "report.md");
execFileSync(process.execPath, ["bin/aisecwatch.mjs", "examples/demo/requirements.txt", "--fail-on", "none", "--markdown", out], {
  stdio: "ignore",
});
const lines = readFileSync(out, "utf8").split("\n");
const summary = lines.find((l) => /dependencies .* advisories/.test(l));
const table = lines.filter((l) => l.startsWith("|"));
if (!summary || table.length < 3) throw new Error("The check returned no table; the README was not changed.");
const shown = table.slice(0, 2 + ROWS);
const more = table.length - shown.length;
const day = new Date().toISOString().slice(0, 10);

const block = [
  START,
  "```sh",
  "npx github:jackluucoding/aisecwatch#v0 examples/demo/requirements.txt",
  "```",
  "",
  summary,
  "",
  ...shown,
  ...(more > 0 ? ["", `…and ${more} more rows in the full report. Run on ${day}; the results change as advisories are published.`] : [`Run on ${day}.`]),
  END,
].join("\n");

const readme = readFileSync("README.md", "utf8");
const a = readme.indexOf(START);
const b = readme.indexOf(END);
if (a === -1 || b === -1) throw new Error("README.md has no demo markers.");
writeFileSync("README.md", readme.slice(0, a) + block + readme.slice(b + END.length));
console.log(`Demo block written (${shown.length - 2} of ${table.length - 2} rows, ${day}).`);
