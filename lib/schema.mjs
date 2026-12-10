/**
 * The API's answer as the rest of the tool reads it. Every field the tool uses gets a safe value
 * when the API leaves it out or sends null, fields the tool does not know are kept as they came
 * (so --json stays complete), and a severity is read into the four levels the gate compares.
 */

const SEVERITIES = { critical: "critical", high: "high", moderate: "medium", medium: "medium", low: "low", info: "low", informational: "low", none: "low" };

/** One of critical, high, medium, low; null when the advisory gives none; medium for a word this tool does not know. */
export function readSeverity(value) {
  if (value === null || value === undefined || value === "") return { severity: null, unknown: false };
  const known = SEVERITIES[String(value).toLowerCase()];
  return known ? { severity: known, unknown: false } : { severity: "medium", unknown: true };
}

const list = (v) => (Array.isArray(v) ? v : []);
const text = (v, fallback) => (typeof v === "string" && v ? v : fallback);

export function normalizeReport(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const notes = list(r.notes).filter((n) => typeof n === "string");
  const unknownSeverities = new Set();
  const vulnerabilities = list(r.vulnerabilities).map((v) => {
    const pkg = v?.package ?? {};
    const sev = readSeverity(v?.severity);
    if (sev.unknown) unknownSeverities.add(String(v.severity));
    return {
      ...v,
      id: text(v?.id, "unknown advisory"),
      aliases: list(v?.aliases),
      cwes: list(v?.cwes),
      fixedVersions: list(v?.fixedVersions),
      severity: sev.severity,
      package: { ...pkg, name: text(pkg.name, "unknown package"), version: text(pkg.version, "unknown version"), direct: pkg.direct === true },
    };
  });
  if (unknownSeverities.size) notes.push(`The API sent a severity this version does not know (${[...unknownSeverities].join(", ")}); it was read as medium. Update aisecwatch to read it exactly.`);
  const s = r.summary ?? {};
  const count = (v, fallback) => (Number.isFinite(v) ? v : fallback);
  return {
    ...r,
    summary: {
      ...s,
      dependencies: count(s.dependencies, 0),
      direct: count(s.direct, 0),
      pinned: count(s.pinned, 0),
      llmComponents: count(s.llmComponents, list(r.llmComponents).length),
      vulnerabilities: count(s.vulnerabilities, vulnerabilities.length),
      vulnerablePackages: count(s.vulnerablePackages, new Set(vulnerabilities.map((v) => v.package.name)).size),
      authority: list(s.authority),
    },
    vulnerabilities,
    upgrades: list(r.upgrades),
    watch: list(r.watch).filter((w) => w && typeof w.url === "string"),
    llmComponents: list(r.llmComponents),
    controls: list(r.controls),
    notes,
  };
}
