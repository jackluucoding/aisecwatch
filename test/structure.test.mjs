/**
 * Rules of this repository, checked so that they hold without anyone remembering them:
 * where code lives, which module may reach the network, which names are retired, and which
 * comments are not allowed. A failure names the rule and the file.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { HELP } from "../lib/options.mjs";
import { LOCAL_KINDS, READERS } from "../lib/local/payload.mjs";
import { KNOWN } from "../lib/discover.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SKIP = new Set(["node_modules", ".git"]);

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    if (SKIP.has(name)) return [];
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

const all = files(ROOT).map((p) => ({ path: relative(ROOT, p).replace(/\\/g, "/"), text: readFileSync(p, "utf8") }));
const code = all.filter((f) => /^(bin|lib)\/.*\.mjs$/.test(f.path));

test("bin/ holds only the entry point; the code lives in lib/", () => {
  assert.deepEqual(all.filter((f) => f.path.startsWith("bin/")).map((f) => f.path), ["bin/aisecwatch.mjs"]);
});

test("lib/ never imports from bin/", () => {
  for (const f of code.filter((f) => f.path.startsWith("lib/"))) assert.ok(!/from\s+["'][./]*bin\//.test(f.text), `${f.path} imports from bin/`);
});

test("only lib/api.mjs reaches the network", () => {
  for (const f of code) {
    if (f.path === "lib/api.mjs") continue;
    assert.ok(!/\bfetch\s*\(|node:https?\b|node:net\b|XMLHttpRequest/.test(f.text), `${f.path} reaches the network; send through lib/api.mjs`);
  }
});

test("the retired name stack-check appears nowhere", () => {
  for (const f of all.filter((f) => f.path !== "test/structure.test.mjs")) assert.ok(!/stack-check/i.test(f.text) && !/stack-check/i.test(f.path), `${f.path} uses the retired name stack-check`);
});

test("no comment excuses a shortcut", () => {
  const excuse = /\/\/.*\b(TODO|FIXME|HACK|XXX|for now|so far|temporary|workaround|quick fix)\b|\/\*[\s\S]*?\b(TODO|FIXME|HACK|for now|so far|temporary|workaround)\b[\s\S]*?\*\//i;
  for (const f of code) assert.ok(!excuse.test(f.text), `${f.path} has a comment that excuses a shortcut; fix the code or state what it computes`);
});

test("every file --local reads has a reader, is found by discovery, and is named in the help, the README and llms.txt", () => {
  const readme = readFileSync(join(ROOT, "README.md"), "utf8");
  const llms = readFileSync(join(ROOT, "llms.txt"), "utf8");
  for (const kind of LOCAL_KINDS) {
    assert.equal(typeof READERS[kind]?.read, "function");
    assert.ok(KNOWN.includes(kind), `${kind} is not in KNOWN`);
    assert.ok(HELP.includes(kind), `${kind} is not named in the help`);
    assert.ok(readme.includes(kind), `${kind} is not named in README.md`);
    assert.ok(llms.includes(kind), `${kind} is not named in llms.txt`);
  }
});

test("the Action's metadata meets the GitHub Marketplace rules", () => {
  const action = readFileSync(join(ROOT, "action.yml"), "utf8");
  const description = /^description: "(.*)"$/m.exec(action)?.[1] ?? "";
  assert.ok(description.length > 0 && description.length <= 125, `the description has ${description.length} characters; the Marketplace allows 125`);
  assert.match(action, /^branding:\n  icon: "[a-z-]+"\n  color: "(white|black|yellow|blue|green|orange|red|purple|gray-dark)"$/m);
});

test("npm releases are off until switched on, use no token, check the version first, and are only staged", () => {
  const release = readFileSync(join(ROOT, ".github", "workflows", "release.yml"), "utf8");
  assert.match(release, /if: vars\.NPM_PUBLISH == 'true'/);
  assert.match(release, /id-token: write/);
  assert.doesNotMatch(release, /NPM_TOKEN|NODE_AUTH_TOKEN|secrets\./);
  assert.ok(release.indexOf("npm test") < release.indexOf("npm stage publish") && release.includes('"$GITHUB_REF_NAME"'));
  assert.doesNotMatch(release, /run: npm publish/, "a release is staged and approved by a maintainer, never published directly");
  assert.match(release, /npm install -g npm@\d+\.\d+\.\d+/);
  for (const uses of release.match(/uses: \S+/g)) assert.match(uses, /@[0-9a-f]{40}$/, `${uses} is not pinned to a commit`);
});

test("the report the API sends is read through lib/schema.mjs", () => {
  const api = readFileSync(join(ROOT, "lib", "api.mjs"), "utf8");
  assert.match(api, /return normalizeReport\(json\.data\)/);
});

test("the package ships every folder the entry point needs, and the Action runs the entry point", () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  assert.ok(pkg.files.includes("bin/") && pkg.files.includes("lib/"));
  assert.deepEqual(pkg.bin, { aisecwatch: "bin/aisecwatch.mjs" });
  const action = readFileSync(join(ROOT, "action.yml"), "utf8");
  assert.match(action, /bin\/aisecwatch\.mjs/);
  assert.match(action, /AISECWATCH_CLIENT: action/);
  assert.ok(existsSync(join(ROOT, "bin/aisecwatch.mjs")));
});
