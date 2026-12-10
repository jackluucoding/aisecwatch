/**
 * `--local`: the lockfiles stay on this machine, and only a minimal CycloneDX 1.6 document goes to
 * the API, with each package's name, version, scope (property aisecwatch:scope) and whether the
 * project depends on it directly. No file text, registry address, hash or script is sent.
 *
 * A file kind is read locally only when READERS has a reader for it; test/structure.test.mjs keeps
 * READERS, LOCAL_KINDS and the help text in step.
 */
import { npmRegistry, npmUnknownReason, readPackageLock } from "./npm.mjs";
import { normalizePypi, pypiRegistry, pypiUnknownReason, readPipfileLock, readPoetryLock, readUvLock } from "./pypi.mjs";

const npm = { read: readPackageLock, registry: npmRegistry, unknownReason: npmUnknownReason };
const pypi = (read) => ({ read, registry: pypiRegistry, unknownReason: pypiUnknownReason });

export const READERS = {
  "package-lock.json": npm,
  "npm-shrinkwrap.json": npm,
  "uv.lock": pypi(readUvLock),
  "poetry.lock": pypi(readPoetryLock),
  "Pipfile.lock": pypi(readPipfileLock),
};

export const LOCAL_KINDS = Object.keys(READERS);

/** pkg:npm/%40scope/name@1.2.3 and pkg:pypi/name@1.0, encoded as the purl spec asks. */
export function purlOf(p) {
  const version = p.version ? `@${encodeURIComponent(p.version)}` : "";
  if (p.ecosystem === "pypi") return `pkg:pypi/${encodeURIComponent(normalizePypi(p.name))}${version}`;
  if (p.ecosystem === "npm") return `pkg:npm/${p.name.split("/").map(encodeURIComponent).join("/")}${version}`;
  throw new Error(`no package URL rule for the ecosystem ${p.ecosystem}; add one in purlOf with a test`);
}

export function toCycloneDx(packages) {
  const components = packages.map((p) => {
    const purl = purlOf(p);
    const component = { type: "library", "bom-ref": purl, name: p.name, purl, properties: [{ name: "aisecwatch:scope", value: p.scope }] };
    return p.version ? { ...component, version: p.version } : component;
  });
  return {
    bomFormat: "CycloneDX",
    specVersion: "1.6",
    metadata: { component: { type: "application", "bom-ref": "project", name: "project" } },
    components,
    dependencies: [{ ref: "project", dependsOn: components.filter((_, i) => packages[i].direct).map((c) => c["bom-ref"]) }],
  };
}

const packagesWord = (n) => `${n} ${n === 1 ? "package" : "packages"}`;
const verbs = (n, one, many) => (n === 1 ? one : many);

function countNotes(filename, counts, reader) {
  const notes = [];
  const say = (n, text) => n && notes.push(`${packagesWord(n)} in ${filename} ${text(n)}.`);
  say(counts.private, (n) => `${verbs(n, "comes", "come")} from a registry other than ${reader.registry} and ${verbs(n, "was", "were")} not sent`);
  say(counts.unknown, (n) => `${verbs(n, "has", "have")} no recorded registry address (${reader.unknownReason}) and ${verbs(n, "was", "were")} not sent`);
  say(counts.excluded, (n) => `${verbs(n, "is", "are")} in an excluded scope and ${verbs(n, "was", "were")} not sent`);
  say(counts.other, (n) => `${verbs(n, "comes", "come")} from Git, a URL or a local path and ${verbs(n, "was", "were")} not sent, since advisory databases cover registry releases only`);
  return notes;
}

/** Reads the files given for --local. `files` is [{ filename, content }]. */
export function localPayload(files, excludeScopes = []) {
  const notes = [];
  const all = new Map();
  for (const f of files) {
    const reader = READERS[f.filename];
    if (!reader) {
      notes.push(`${f.filename} was not read: --local reads ${LOCAL_KINDS.join(", ")}, and nothing from this file was sent.`);
      continue;
    }
    let read;
    try {
      read = reader.read(f.content, excludeScopes);
    } catch (e) {
      notes.push(`${f.filename} ${e.message}, and nothing from it was sent.`);
      continue;
    }
    for (const p of read.packages) {
      const key = `${p.ecosystem}:${p.name}@${p.version}`;
      const prev = all.get(key);
      if (!prev) all.set(key, { ...p });
      else {
        prev.direct ||= p.direct;
        if (p.scope === "runtime") prev.scope = "runtime";
      }
    }
    notes.push(...countNotes(f.filename, read.counts, reader));
  }
  const packages = [...all.values()];
  return { packages, document: packages.length ? toCycloneDx(packages) : null, notes };
}
