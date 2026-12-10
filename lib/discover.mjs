/** Which files a check reads when none are named, and the size limits the API sets. */

export const KNOWN = [
  "package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock",
  "poetry.lock", "uv.lock", "Pipfile.lock", "requirements.txt", "go.sum", "Cargo.lock",
  "package.json", "pyproject.toml", "go.mod", "Cargo.toml",
  "bom.json", "sbom.json", "bom.cdx.json", "sbom.cdx.json", "sbom.spdx.json",
];

/** A manifest is read only when none of these lockfiles is present beside it. */
export const LOCK_FOR = {
  "package.json": ["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock"],
  "pyproject.toml": ["poetry.lock", "uv.lock"],
  "go.mod": ["go.sum"],
  "Cargo.toml": ["Cargo.lock"],
};

export const MAX_FILES = 5;
export const MAX_BYTES = 2 * 1024 * 1024;
export const MAX_SBOM_BYTES = 5 * 1024 * 1024;

export const isSbom = (f) => /(^|[\\/])s?bom(\.cdx|\.spdx)?\.json$|\.(cdx|spdx)\.json$/i.test(f);

/** The files to check among those present: lockfiles, and a manifest only when its lockfile is absent. */
export function discover(isPresent) {
  const present = KNOWN.filter(isPresent);
  return present.filter((f) => !(LOCK_FOR[f] ?? []).some((lock) => present.includes(lock))).slice(0, MAX_FILES);
}
