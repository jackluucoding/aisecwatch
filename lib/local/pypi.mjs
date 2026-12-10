/**
 * uv.lock and Pipfile.lock, read on this machine.
 * A package is sent only when its lockfile records that it came from the public PyPI index.
 * Packages from another index, Git, a URL or a local path are left out and counted.
 *
 * uv.lock is read line by line in the layout uv writes, not with a general TOML parser: it takes
 * each [[package]]'s name, version and source, and the dependency lists of the project's own
 * packages (those with a local source), which make a package direct.
 */

const PUBLIC_PYPI = /^https:\/\/(pypi\.org|pypi\.python\.org)\/simple\/?$/;
const LOCAL_SOURCE_KEYS = ["editable", "virtual", "directory", "path"];

/** PEP 503 normalized name, as the purl spec asks for PyPI. */
export const normalizePypi = (name) => name.toLowerCase().replace(/[-_.]+/g, "-");

const quoted = (line, key) => {
  const m = new RegExp(`(?:^|[{,\\s])${key}\\s*=\\s*"([^"]*)"`).exec(line);
  return m ? m[1] : null;
};

function sourceKind(line) {
  if (LOCAL_SOURCE_KEYS.some((k) => quoted(line, k) !== null || new RegExp(`\\b${k}\\s*=\\s*true`).test(line))) return "local";
  if (quoted(line, "git") !== null || quoted(line, "url") !== null) return "other";
  const registry = quoted(line, "registry");
  if (registry === null) return "unknown";
  return PUBLIC_PYPI.test(registry) ? "public" : "private";
}

const RANK = { runtime: 0, peer: 1, optional: 2, dev: 3 };

export const pypiRegistry = "the public PyPI index";
export const pypiUnknownReason = "no source recorded for the package";

/** Reads a uv.lock. Returns the same shape as readPackageLock. */
export function readUvLock(text) {
  const lines = text.split(/\r?\n/);
  const packages = [];
  let pkg = null;
  let section = "other";
  let array = null; // { scope } while inside a multi-line array whose entries name dependencies, or { skip: true }

  const addDep = (line, scope) => {
    const name = quoted(line, "name");
    if (pkg && name) pkg.deps.push({ name, scope });
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (array) {
      if (line === "]") {
        array = null;
        continue;
      }
      if (!array.skip) addDep(line, array.scope);
      continue;
    }
    if (line === "[[package]]") {
      pkg = { name: null, version: null, source: "unknown", deps: [] };
      packages.push(pkg);
      section = "package";
      continue;
    }
    if (line.startsWith("[")) {
      section = line === "[package.optional-dependencies]" ? "optional" : line === "[package.dev-dependencies]" ? "dev" : "other";
      continue;
    }
    const m = /^([A-Za-z0-9_.-]+)\s*=\s*(.*)$/.exec(line);
    if (!m || !pkg) continue;
    const [, key, value] = m;
    const opensArray = value.startsWith("[") && !value.endsWith("]");
    if (section === "package") {
      if (key === "name") pkg.name = quoted(line, "name");
      else if (key === "version") pkg.version = quoted(line, "version");
      else if (key === "source") pkg.source = sourceKind(value);
      else if (key === "dependencies") {
        if (opensArray) array = { scope: "runtime" };
        else for (const part of value.split("},")) addDep(part, "runtime");
      } else if (opensArray) array = { skip: true };
    } else if (section === "optional" || section === "dev") {
      const scope = section;
      if (opensArray) array = { scope };
      else for (const part of value.split("},")) addDep(part, scope);
    } else if (opensArray) {
      array = { skip: true };
    }
  }
  if (packages.length === 0) throw new Error("has no [[package]] entries");

  const directScope = new Map();
  for (const p of packages) {
    if (p.source !== "local") continue;
    for (const d of p.deps) {
      const k = normalizePypi(d.name);
      const prev = directScope.get(k);
      if (!prev || RANK[d.scope] < RANK[prev]) directScope.set(k, d.scope);
    }
  }

  const out = [];
  const counts = { private: 0, other: 0, unknown: 0, excluded: 0 };
  for (const p of packages) {
    if (!p.name || !p.version || p.source === "local") continue;
    if (p.source !== "public") {
      counts[p.source]++;
      continue;
    }
    const scope = directScope.get(normalizePypi(p.name));
    out.push({ ecosystem: "pypi", name: p.name, version: p.version, direct: scope !== undefined, scope: scope ?? "runtime" });
  }
  return { packages: out, counts };
}

/**
 * Reads a poetry.lock (Poetry 1.x marks development packages with `category`, 2.x with `groups`).
 * poetry.lock does not record direct dependencies, so none is direct. A package with no
 * [package.source] comes from PyPI; one whose source names another index is left out.
 */
export function readPoetryLock(text) {
  const packages = [];
  let pkg = null;
  let section = "other";
  let skipping = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (skipping) {
      if (line === "]") skipping = false;
      continue;
    }
    if (line === "[[package]]") {
      pkg = { name: null, version: null, category: null, groups: [], optional: false, sourceType: null, sourceUrl: null };
      packages.push(pkg);
      section = "package";
      continue;
    }
    if (line.startsWith("[")) {
      section = line === "[package.source]" ? "source" : "other";
      continue;
    }
    const m = /^([A-Za-z0-9_.-]+)\s*=\s*(.*)$/.exec(line);
    if (!m || !pkg) continue;
    const [, key, value] = m;
    if (value.startsWith("[") && !value.endsWith("]")) {
      skipping = true;
      continue;
    }
    if (section === "package") {
      if (key === "name") pkg.name = quoted(line, "name");
      else if (key === "version") pkg.version = quoted(line, "version");
      else if (key === "category") pkg.category = quoted(line, "category");
      else if (key === "optional") pkg.optional = value === "true";
      else if (key === "groups") pkg.groups = [...value.matchAll(/"([^"]*)"/g)].map((g) => g[1]);
    } else if (section === "source") {
      if (key === "type") pkg.sourceType = quoted(line, "type");
      else if (key === "url") pkg.sourceUrl = quoted(line, "url");
    }
  }
  if (packages.length === 0) throw new Error("has no [[package]] entries");

  const out = [];
  const counts = { private: 0, other: 0, unknown: 0, excluded: 0 };
  for (const p of packages) {
    if (!p.name || !p.version) continue;
    if (["git", "directory", "file", "url"].includes(p.sourceType)) {
      counts.other++;
      continue;
    }
    if (p.sourceType !== null && !(p.sourceUrl && PUBLIC_PYPI.test(p.sourceUrl))) {
      counts.private++;
      continue;
    }
    const dev = p.category === "dev" || (p.groups.length > 0 && !p.groups.includes("main"));
    out.push({ ecosystem: "pypi", name: p.name, version: p.version, direct: false, scope: dev ? "dev" : p.optional ? "optional" : "runtime" });
  }
  return { packages: out, counts };
}

/** Reads a Pipfile.lock. Pipfile.lock does not record direct dependencies, so none is direct. */
export function readPipfileLock(text) {
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error("is not valid JSON");
  }
  const sources = Array.isArray(json?._meta?.sources) ? json._meta.sources : [];
  const publicByName = new Map(sources.map((s) => [s?.name, typeof s?.url === "string" && PUBLIC_PYPI.test(s.url)]));
  // With no index named, pipenv uses the first source.
  const defaultPublic = sources.length === 0 ? false : publicByName.get(sources[0]?.name) === true;
  const out = [];
  const counts = { private: 0, other: 0, unknown: 0, excluded: 0 };
  let found = false;
  for (const [section, scope] of [["default", "runtime"], ["develop", "dev"]]) {
    const deps = json?.[section];
    if (!deps || typeof deps !== "object") continue;
    found = true;
    for (const [name, entry] of Object.entries(deps)) {
      if (!entry || typeof entry !== "object") continue;
      if (["git", "path", "file", "editable"].some((k) => entry[k] !== undefined)) {
        counts.other++;
        continue;
      }
      const isPublic = typeof entry.index === "string" ? publicByName.get(entry.index) === true : defaultPublic;
      if (!isPublic) {
        counts.private++;
        continue;
      }
      const raw = typeof entry.version === "string" ? entry.version.replace(/^===?\s*/, "") : null;
      out.push({ ecosystem: "pypi", name, version: raw && !raw.includes("*") ? raw : null, direct: false, scope });
    }
  }
  if (!found) throw new Error('has neither a "default" nor a "develop" section');
  return { packages: out, counts };
}
