/**
 * Property test of the --local promise: for random lockfiles, the request never carries a package
 * that is not recorded as coming from the public registry, nor any registry address, hash or path.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { localPayload } from "../lib/local/payload.mjs";

function random(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

const ORIGINS = ["public", "yarn", "private", "mirror", "git", "file", "none", "tarball"];
const resolvedFor = (origin, name) =>
  ({
    public: `https://registry.npmjs.org/${name}/-/x-1.0.0.tgz`,
    yarn: `https://registry.yarnpkg.com/${name}/-/x-1.0.0.tgz`,
    private: `https://npm.secret-host.example/${name}/-/x-1.0.0.tgz`,
    mirror: `https://registry.npmmirror.com/${name}/-/x-1.0.0.tgz`,
    git: "git+ssh://git@secret-host.example/x.git#abc",
    file: "file:../secret-path",
    tarball: "https://secret-host.example/x.tgz",
  })[origin];

test("no non-public package, address, hash or path leaves with --local (500 random lockfiles)", () => {
  const next = random(20261210);
  for (let run = 0; run < 500; run++) {
    const packages = { "": { name: "app", dependencies: {} } };
    const allowed = new Set();
    const forbidden = new Set();
    const count = 1 + Math.floor(next() * 12);
    for (let i = 0; i < count; i++) {
      const origin = ORIGINS[Math.floor(next() * ORIGINS.length)];
      const scoped = next() < 0.4;
      const name = scoped ? `@s${run}x${i}/p${i}` : `p${run}x${i}`;
      const nested = next() < 0.3 ? `node_modules/parent${i}/` : "";
      const entry = { version: "1.0.0", integrity: "sha512-SECRETHASH" };
      const resolved = resolvedFor(origin, name);
      if (resolved) entry.resolved = resolved;
      if (next() < 0.2) entry.inBundle = true;
      packages[`${nested}node_modules/${name}`] = entry;
      if (next() < 0.5) packages[""].dependencies[name] = "1.0.0";
      ((origin === "public" || origin === "yarn") && resolved ? allowed : forbidden).add(name);
    }
    const { document } = localPayload([{ filename: "package-lock.json", content: JSON.stringify({ lockfileVersion: 3, packages }) }]);
    const sent = JSON.stringify(document ?? {});
    for (const name of forbidden) if (!allowed.has(name)) assert.ok(!sent.includes(`"name":"${name}"`), `run ${run}: ${name} was sent`);
    for (const secret of ["secret-host", "secret-path", "SECRETHASH", "registry.npmjs.org", "npmmirror", "resolved", "integrity"]) {
      assert.ok(!sent.includes(secret), `run ${run}: "${secret}" appears in the request`);
    }
  }
});
