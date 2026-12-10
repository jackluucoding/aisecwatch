import { test } from "node:test";
import assert from "node:assert/strict";
import { parseArgs, HELP } from "../lib/options.mjs";
import { discover } from "../lib/discover.mjs";
import { failing, toMarkdown, toSarif } from "../lib/report.mjs";
import { clientName } from "../lib/api.mjs";

test("options: values, lists, and errors that say what to do", () => {
  const o = parseArgs(["poetry.lock", "--mission", "HIGH", "--local", "--exclude-scope", "@a,@b", "--fail-on", "critical"]);
  assert.deepEqual([o.files, o.mission, o.local, o.excludeScopes, o.failOn], [["poetry.lock"], "high", true, ["@a", "@b"], "critical"]);
  assert.throws(() => parseArgs(["--mission", "max"]), /--mission must be one of low, medium, high/);
  assert.throws(() => parseArgs(["--exclude-scope", "acme"]), /npm scopes such as @acme/);
  assert.throws(() => parseArgs(["--lokal"]), /unknown option --lokal/);
  assert.deepEqual(parseArgs(["my project/package-lock.json"]).files, ["my project/package-lock.json"]);
  assert.throws(() => parseArgs(["mcp"]), /aisecwatch mcp is planned/);
  assert.deepEqual(parseArgs(["requirements.txt", "fix"]).files, ["requirements.txt", "fix"]);
});

test("help names every option the parser accepts", () => {
  for (const flag of ["--fail-on", "--mission", "--local", "--exclude-scope", "--show-payload", "--json", "--sarif", "--cyclonedx", "--markdown", "--no-osv", "--api"]) {
    assert.ok(HELP.includes(flag), `${flag} is missing from the help`);
  }
});

test("discovery prefers lockfiles and reads a manifest only without its lockfile", () => {
  const present = (names) => (f) => names.includes(f);
  assert.deepEqual(discover(present(["package.json", "package-lock.json", "pyproject.toml"])), ["package-lock.json", "pyproject.toml"]);
  assert.deepEqual(discover(present(["pyproject.toml", "uv.lock"])), ["uv.lock"]);
});

test("the client names the Action when the Action runs it", () => {
  assert.equal(clientName({ AISECWATCH_CLIENT: "action" }), "action");
  assert.equal(clientName({}), "cli");
});

const REPORT = {
  summary: { dependencies: 2, direct: 2, pinned: 2, llmComponents: 1, vulnerabilities: 2, vulnerablePackages: 1, authority: ["shell"] },
  vulnerabilities: [
    { id: "GHSA-a", aliases: ["CVE-1"], summary: "x", severity: "critical", cwes: ["CWE-94"], fixedVersions: ["1.3.0"], package: { name: "langflow", version: "1.2.0", direct: true }, record: { url: "https://aisecwatch.com/issues/1" }, decision: { label: "Act" }, knownExploited: true, scope: "ai" },
    { id: "GHSA-b", aliases: [], summary: null, severity: null, cwes: [], fixedVersions: [], package: { name: "requests", version: "2.19.0", direct: false }, record: null, decision: { label: "Track" }, knownExploited: false, scope: "general" },
  ],
  upgrades: [{ name: "langflow", from: "1.2.0", to: "1.3.0", clears: 1, advisories: 1, sameLine: true }],
  llmComponents: [{ name: "langflow", version: "1.2.0", direct: true }],
  controls: [],
  notes: ["a note"],
};

test("Markdown lists new advisories to watch apart from the findings", () => {
  const md = toMarkdown({ ...REPORT, watch: [{ id: "CVE-2099-1", url: "https://aisecwatch.com/issues/9", published: "2026-12-09T00:00:00Z", title: "Flaw", packages: ["langflow@1.2.0"] }] }, "https://aisecwatch.com");
  assert.match(md, /### New advisories to watch/);
  assert.match(md, /- \[CVE-2099-1\]\(https:\/\/aisecwatch\.com\/issues\/9\) \(2026-12-09\): Flaw\. Names `langflow@1\.2\.0`\./);
  assert.doesNotMatch(toMarkdown(REPORT, "https://aisecwatch.com"), /New advisories to watch/);
});

test("Markdown shows priority, the known-exploited mark and notes", () => {
  const md = toMarkdown(REPORT, "https://aisecwatch.com");
  assert.match(md, /\| Act \| `langflow@1\.2\.0` \| \[GHSA-a\]\(https:\/\/aisecwatch\.com\/issues\/1\) \(known exploited\) \| critical \| 1\.3\.0 \|/);
  assert.match(md, /\| Track \| `requests@2\.19\.0` \(indirect\) \| \[GHSA-b\]\(https:\/\/osv\.dev\/vulnerability\/GHSA-b\) \| see advisory \| no fix listed \|/);
  assert.match(md, /> a note/);
});

test("SARIF carries priority, known-exploited status and scope; the gate counts a missing severity as medium", () => {
  const sarif = toSarif(REPORT, ["requirements.txt"], "https://aisecwatch.com");
  assert.deepEqual(sarif.runs[0].results[0].properties, { priority: "Act", knownExploited: true, scope: "ai" });
  assert.equal(sarif.runs[0].results[1].level, "warning");
  assert.equal(failing(REPORT, "high").length, 1);
  assert.equal(failing(REPORT, "medium").length, 2);
});
