/**
 * package-lock.json and npm-shrinkwrap.json (lockfileVersion 2 and 3), read on this machine.
 * A package is kept only when the lockfile records it as coming from the public npm registry.
 */

const PUBLIC_NPM = /^https:\/\/registry\.(npmjs\.org|yarnpkg\.com)\//;
const LOCKED_VERSION = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.+-]*)?$/;
const SECTIONS = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function scopeOf(entry) {
  if (entry.dev === true || entry.devOptional === true) return "dev";
  if (entry.optional === true) return "optional";
  if (entry.peer === true) return "peer";
  return "runtime";
}

export const npmRegistry = "the public npm registry";
export const npmUnknownReason = "bundled packages, or a lockfile written with omit-lockfile-registry-resolved";

export function readPackageLock(text, excludeScopes = []) {
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error("is not valid JSON");
  }
  const packages = isObject(json) ? json.packages : null;
  if (!isObject(packages)) throw new Error('has no "packages" map (lockfileVersion 1 is not read with --local; run npm install with npm 7 or later)');

  const root = isObject(packages[""]) ? packages[""] : {};
  const rootNames = new Set(SECTIONS.flatMap((s) => (isObject(root[s]) ? Object.keys(root[s]) : [])));
  const marker = "node_modules/";
  const out = new Map();
  const counts = { private: 0, other: 0, unknown: 0, excluded: 0 };

  for (const [path, entry] of Object.entries(packages)) {
    if (path === "" || !isObject(entry)) continue;
    const at = path.lastIndexOf(marker);
    if (at < 0 || entry.link === true) continue;
    const pathName = path.slice(at + marker.length);
    const name = typeof entry.name === "string" ? entry.name : pathName;
    const version = typeof entry.version === "string" ? entry.version : null;
    if (!version) continue;
    const resolved = typeof entry.resolved === "string" ? entry.resolved : null;
    if (!LOCKED_VERSION.test(version) || (resolved !== null && /^(git\+|git:|file:)/.test(resolved))) counts.other++;
    else if (resolved === null) counts.unknown++;
    else if (!PUBLIC_NPM.test(resolved)) counts.private++;
    else if (excludeScopes.some((s) => name.startsWith(`${s}/`))) counts.excluded++;
    else {
      const direct = at === 0 && rootNames.has(pathName);
      const scope = scopeOf(entry);
      const key = `${name}@${version}`;
      const prev = out.get(key);
      if (!prev) out.set(key, { ecosystem: "npm", name, version, direct, scope });
      else {
        prev.direct ||= direct;
        if (scope === "runtime") prev.scope = "runtime";
      }
    }
  }
  return { packages: [...out.values()], counts };
}
