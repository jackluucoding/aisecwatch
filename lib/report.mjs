/** The report as Markdown and as SARIF, and the gate that sets the exit code. */
import { RANK } from "./options.mjs";

/** An advisory with no severity counts as medium for the gate and for SARIF levels (lib/schema.mjs reads the others). */
export const severityOf = (v) => v.severity ?? "medium";

export function failing(report, failOn) {
  const threshold = RANK[failOn];
  return report.vulnerabilities.filter((v) => RANK[severityOf(v)] >= threshold);
}

export function toMarkdown(report, api) {
  const s = report.summary;
  const out = [
    "## Dependency check",
    "",
    `${s.dependencies} dependencies (${s.direct} direct, ${s.pinned} pinned), ${s.llmComponents} LLM components, ${s.vulnerabilities} advisories on ${s.vulnerablePackages} pinned packages.`,
  ];
  if (s.authority.length) out.push(`Authority reachable from dependencies: ${s.authority.join(", ")}.`);
  if (report.vulnerabilities.length) {
    out.push("", "| Priority | Package | Advisory | Severity | Fixed in |", "|---|---|---|---|---|");
    for (const v of report.vulnerabilities.slice(0, 100)) {
      const url = v.record?.url ?? `https://osv.dev/vulnerability/${v.id}`;
      const exploited = v.knownExploited ? " (known exploited)" : "";
      out.push(`| ${v.decision?.label ?? ""} | \`${v.package.name}@${v.package.version}\`${v.package.direct ? "" : " (indirect)"} | [${v.id}](${url})${exploited} | ${v.severity ?? "see advisory"} | ${v.fixedVersions.join(", ") || "no fix listed"} |`);
    }
  }
  const upgrades = (report.upgrades ?? []).filter((u) => u.to !== null);
  if (upgrades.length) {
    out.push("", "### Upgrades", "");
    for (const u of upgrades) {
      const newLine = u.sameLine === false ? ", and it is a new major line, so check for breaking changes" : "";
      out.push(`- \`${u.name}\` ${u.from} to ${u.to}: clears ${u.clears} of ${u.advisories} advisories${newLine}.`);
    }
  }
  if (report.watch?.length) {
    out.push("", "### New advisories to watch", "", "Published in the last two weeks and naming a package of this project, with no affected versions stated yet, so not counted as findings.", "");
    for (const w of report.watch) out.push(`- [${w.id}](${w.url})${w.published ? ` (${String(w.published).slice(0, 10)})` : ""}: ${String(w.title ?? "").replace(/\s+/g, " ").slice(0, 140)}. Names ${(w.packages ?? []).map((p) => `\`${p}\``).join(", ")}.`);
  }
  if (report.llmComponents.length) {
    out.push("", "### LLM components", "");
    for (const c of report.llmComponents) out.push(`- \`${c.name}\` ${c.version ?? c.versionSpec ?? ""}${c.direct ? "" : " (indirect)"}`);
  }
  if (report.controls.length) {
    out.push("", "### Controls", "");
    for (const c of report.controls) out.push(`- **${c.title}.** ${c.why}`);
  }
  for (const n of report.notes) out.push("", `> ${n}`);
  out.push("", `Report by [AI Sec Watch](${api}/integrations). Advisory data from OSV.`);
  return out.join("\n");
}

export function toSarif(report, files, api) {
  const level = (sev) => (sev === "critical" || sev === "high" ? "error" : sev === "medium" ? "warning" : "note");
  const rules = new Map();
  const results = [];
  const uri = files[0] ?? "package.json";
  for (const v of report.vulnerabilities) {
    if (!rules.has(v.id)) {
      rules.set(v.id, {
        id: v.id,
        name: v.id,
        shortDescription: { text: v.summary ?? v.id },
        helpUri: v.record?.url ?? `https://osv.dev/vulnerability/${v.id}`,
        properties: { tags: ["security", "dependency", ...v.cwes] },
      });
    }
    const fix = v.fixedVersions.length ? ` Fixed in ${v.fixedVersions.join(", ")}.` : " No fixed version listed.";
    results.push({
      ruleId: v.id,
      level: level(severityOf(v)),
      message: { text: `${v.package.name}@${v.package.version} is affected by ${v.id}${v.aliases.length ? ` (${v.aliases.join(", ")})` : ""}.${fix}` },
      locations: [{ physicalLocation: { artifactLocation: { uri }, region: { startLine: 1 } } }],
      properties: { priority: v.decision?.label ?? null, knownExploited: v.knownExploited ?? null, scope: v.scope ?? null },
    });
  }
  return {
    version: "2.1.0",
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    runs: [{ tool: { driver: { name: "AI Sec Watch dependency check", informationUri: `${api}/integrations`, rules: [...rules.values()] } }, results }],
  };
}
