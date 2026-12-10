import { test } from "node:test";
import assert from "node:assert/strict";
import { readPackageLock } from "../lib/local/npm.mjs";
import { readPipfileLock, readUvLock } from "../lib/local/pypi.mjs";
import { localPayload, purlOf } from "../lib/local/payload.mjs";

const NPM = (name, version) => `https://registry.npmjs.org/${name}/-/${name.split("/").pop()}-${version}.tgz`;

test("package-lock: direct, scope, and what is left out", () => {
  const lock = {
    lockfileVersion: 3,
    packages: {
      "": { name: "app", dependencies: { openai: "4.20.0", "@corp/app": "^1" }, devDependencies: { vitest: "1.0.0" } },
      "node_modules/openai": { version: "4.20.0", resolved: NPM("openai", "4.20.0") },
      "node_modules/vitest": { version: "1.0.0", resolved: NPM("vitest", "1.0.0"), dev: true },
      "node_modules/lodash": { version: "4.17.15", resolved: NPM("lodash", "4.17.15") },
      "node_modules/@corp/app": { version: "1.0.0", resolved: "https://npm.corp.example/@corp/app/-/app-1.0.0.tgz" },
      "node_modules/@corp/app/node_modules/@corp/util": { version: "2.0.0", inBundle: true },
      "node_modules/gitdep": { version: "1.0.0", resolved: "git+https://github.com/x/y.git#abc" },
      "node_modules/m": { version: "1.0.0", resolved: "https://registry.npmmirror.com/m/-/m-1.0.0.tgz" },
      "node_modules/@acme/secret": { version: "1.0.0", resolved: NPM("@acme/secret", "1.0.0") },
      "packages/ws": { version: "1.0.0" },
    },
  };
  const { packages, counts } = readPackageLock(JSON.stringify(lock), ["@acme"]);
  const byName = Object.fromEntries(packages.map((p) => [p.name, p]));
  assert.deepEqual(Object.keys(byName).sort(), ["lodash", "openai", "vitest"]);
  assert.equal(byName.openai.direct, true);
  assert.equal(byName.lodash.direct, false);
  assert.equal(byName.vitest.scope, "dev");
  assert.deepEqual(counts, { private: 2, other: 1, unknown: 1, excluded: 1 });
});

test("package-lock: lockfileVersion 1 is refused with what to do", () => {
  assert.throws(() => readPackageLock(JSON.stringify({ lockfileVersion: 1, dependencies: {} })), /npm 7 or later/);
});

const UV = `version = 1
requires-python = ">=3.11"

[[package]]
name = "demo"
version = "0.1.0"
source = { editable = "." }
dependencies = [
    { name = "openai" },
]

[package.optional-dependencies]
rag = [
    { name = "chromadb" },
]

[package.dev-dependencies]
dev = [
    { name = "pytest" },
]

[package.metadata]
requires-dist = [
    { name = "openai", specifier = ">=1" },
]

[[package]]
name = "openai"
version = "1.54.0"
source = { registry = "https://pypi.org/simple" }
dependencies = [
    { name = "httpx" },
]
wheels = [
    { url = "https://files.pythonhosted.org/x.whl", hash = "sha256:00" },
]

[[package]]
name = "httpx"
version = "0.27.0"
source = { registry = "https://pypi.org/simple" }

[[package]]
name = "chromadb"
version = "0.5.0"
source = { registry = "https://pypi.org/simple" }

[[package]]
name = "pytest"
version = "8.0.0"
source = { registry = "https://pypi.org/simple" }

[[package]]
name = "corp-sdk"
version = "2.0.0"
source = { registry = "https://pypi.corp.example/simple" }

[[package]]
name = "fromgit"
version = "1.0.0"
source = { git = "https://github.com/x/y?rev=abc" }
`;

test("uv.lock: direct dependencies come from the project's own lists, with their scope", () => {
  const { packages, counts } = readUvLock(UV);
  const byName = Object.fromEntries(packages.map((p) => [p.name, p]));
  assert.deepEqual(Object.keys(byName).sort(), ["chromadb", "httpx", "openai", "pytest"]);
  assert.deepEqual([byName.openai.direct, byName.openai.scope], [true, "runtime"]);
  assert.deepEqual([byName.chromadb.direct, byName.chromadb.scope], [true, "optional"]);
  assert.deepEqual([byName.pytest.direct, byName.pytest.scope], [true, "dev"]);
  assert.equal(byName.httpx.direct, false);
  assert.deepEqual(counts, { private: 1, other: 1, unknown: 0, excluded: 0 });
});

test("Pipfile.lock: the index decides what is sent, and nothing is direct", () => {
  const lock = {
    _meta: { sources: [{ name: "pypi", url: "https://pypi.org/simple" }, { name: "corp", url: "https://pypi.corp.example/simple" }] },
    default: { requests: { version: "==2.19.0" }, "corp-sdk": { version: "==1.0.0", index: "corp" }, local: { path: "." } },
    develop: { pytest: { version: "==8.0.0" } },
  };
  const { packages, counts } = readPipfileLock(JSON.stringify(lock));
  assert.deepEqual(packages.map((p) => [p.name, p.version, p.scope, p.direct]), [["requests", "2.19.0", "runtime", false], ["pytest", "8.0.0", "dev", false]]);
  assert.deepEqual(counts, { private: 1, other: 1, unknown: 0, excluded: 0 });
});

test("an ecosystem without a purl rule is refused, not written as npm", () => {
  assert.throws(() => purlOf({ ecosystem: "maven", name: "org.example:lib", version: "1.0" }), /no package URL rule for the ecosystem maven/);
});

test("purls follow the spec for scoped npm names and PEP 503 names", () => {
  assert.equal(purlOf({ ecosystem: "npm", name: "@modelcontextprotocol/sdk", version: "1.0.0" }), "pkg:npm/%40modelcontextprotocol/sdk@1.0.0");
  assert.equal(purlOf({ ecosystem: "pypi", name: "Langchain_Community", version: "0.0.10" }), "pkg:pypi/langchain-community@0.0.10");
});

test("the payload names files it did not read, and counts in words", () => {
  const { document, notes } = localPayload([
    { filename: "package.json", content: "{}" },
    { filename: "uv.lock", content: UV },
  ]);
  assert.equal(document.components.length, 4);
  assert.match(notes[0], /^package\.json was not read/);
  assert.ok(notes.includes("1 package in uv.lock comes from a registry other than the public PyPI index and was not sent."));
});
