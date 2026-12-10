/**
 * The API will change while old installs keep running. These tests hold the promise that a
 * missing, null or new field never breaks a report or the gate, and that an unknown severity
 * is never let through silently.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeReport, readSeverity } from "../lib/schema.mjs";
import { failing, toMarkdown, toSarif } from "../lib/report.mjs";

const FULL = {
  summary: { dependencies: 2, direct: 1, pinned: 2, llmComponents: 1, vulnerabilities: 1, vulnerablePackages: 1, authority: ["shell"] },
  vulnerabilities: [
    { id: "GHSA-a", aliases: ["CVE-1"], summary: "x", severity: "high", cwes: ["CWE-94"], fixedVersions: ["2.0.0"], package: { name: "p", version: "1.0.0", direct: true }, record: null, decision: { label: "Act" }, knownExploited: true, scope: "ai" },
  ],
  upgrades: [{ name: "p", from: "1.0.0", to: "2.0.0", clears: 1, advisories: 1, sameLine: false }],
  llmComponents: [{ name: "p", version: "1.0.0", direct: true }],
  controls: [{ title: "Patch", why: "because" }],
  notes: ["n"],
};

function random(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

/** Deletes, nulls or replaces fields at random, and adds fields this version does not know. */
function mutate(value, next, depth = 0) {
  if (Array.isArray(value)) return value.map((v) => mutate(v, next, depth + 1));
  if (!value || typeof value !== "object") return value;
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    const r = next();
    if (r < 0.15) continue;
    if (r < 0.25) out[k] = null;
    else if (r < 0.3) out[k] = "surprise";
    else out[k] = mutate(v, next, depth + 1);
  }
  if (next() < 0.3) out[`newField${depth}`] = { nested: true };
  return out;
}

test("reports and the gate survive 1,000 changed API answers", () => {
  const next = random(42);
  for (let i = 0; i < 1000; i++) {
    const report = normalizeReport(mutate(FULL, next));
    assert.doesNotThrow(() => toMarkdown(report, "https://aisecwatch.com"), `answer ${i}`);
    assert.doesNotThrow(() => toSarif(report, ["requirements.txt"], "https://aisecwatch.com"), `answer ${i}`);
    for (const level of ["critical", "high", "medium", "low", "none"]) assert.doesNotThrow(() => failing(report, level));
  }
  assert.doesNotThrow(() => toMarkdown(normalizeReport(null), "https://aisecwatch.com"));
});

test("fields this version does not know are kept for --json", () => {
  const report = normalizeReport({ ...FULL, futureField: [1, 2], vulnerabilities: [{ ...FULL.vulnerabilities[0], epssLater: 0.9 }] });
  assert.deepEqual(report.futureField, [1, 2]);
  assert.equal(report.vulnerabilities[0].epssLater, 0.9);
});

test("severities are read into the gate's four levels, and an unknown one is not let through", () => {
  assert.deepEqual(readSeverity("MODERATE"), { severity: "medium", unknown: false });
  assert.deepEqual(readSeverity(null), { severity: null, unknown: false });
  assert.deepEqual(readSeverity("catastrophic"), { severity: "medium", unknown: true });
  const report = normalizeReport({ ...FULL, vulnerabilities: [{ ...FULL.vulnerabilities[0], severity: "moderate" }, { ...FULL.vulnerabilities[0], id: "GHSA-b", severity: "catastrophic" }] });
  assert.equal(failing(report, "medium").length, 2);
  assert.match(report.notes.at(-1), /severity this version does not know \(catastrophic\)/);
});
