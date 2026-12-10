/** Command-line options of aisecwatch and the help text that describes them. */

export const RANK = { critical: 4, high: 3, medium: 2, low: 1, none: 99 };
export const MISSIONS = ["low", "medium", "high"];
/** Subcommands on the roadmap; a bare word that names one is not read as a file. */
export const PLANNED = ["mcp", "fix"];
const SCOPE = /^@[a-z0-9][a-z0-9._-]*$/i;

export const HELP = `aisecwatch: check a project's dependencies against published advisories, ranked by what to fix first.

Finds lockfiles, manifests and SBOMs in this folder (or takes them as arguments), checks them with
the AI Sec Watch API, prints a Markdown report, can write JSON, SARIF and a CycloneDX AI-BOM, and
exits with 1 when an advisory at or above --fail-on is found. Needs Node.js 18 or later.

Usage:
  aisecwatch [files...] [--fail-on critical|high|medium|low|none] [--mission low|medium|high]
             [--local] [--exclude-scope @acme,@other] [--show-payload]
             [--json out.json] [--sarif out.sarif] [--cyclonedx ai-bom.cdx.json] [--markdown out.md]
             [--no-osv] [--api https://aisecwatch.com]

--mission      How much the software matters to its users and the public. Sets each finding's
               priority by CISA's SSVC table (Act, Attend, Track*, Track). Default medium.
--local        Reads package-lock.json, npm-shrinkwrap.json, uv.lock, poetry.lock and Pipfile.lock on this
               machine and sends only the packages they name (name, version, scope, direct or not).
               Packages the lockfile does not record as coming from the public npm registry or the
               public PyPI index are left out and counted. Other files are not read or sent.
--exclude-scope  npm scopes to leave out with --local. A private package published to the public
               npm registry under a paid scope looks public by its address, so name its scope here.
--show-payload Prints the request that would be sent, and sends nothing.
--no-osv       Skips the vulnerability lookup in OSV (osv.dev), which receives package names and
               pinned versions.

Exit codes: 0 nothing at or above --fail-on, 1 at least one, 2 the check could not run.`;

export function parseArgs(argv) {
  const opts = {
    files: [],
    failOn: "high",
    osv: true,
    api: "https://aisecwatch.com",
    json: null,
    sarif: null,
    markdown: null,
    cyclonedx: null,
    mission: null,
    local: false,
    excludeScopes: [],
    showPayload: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--fail-on") opts.failOn = (argv[++i] ?? "high").toLowerCase();
    else if (a === "--json") opts.json = argv[++i];
    else if (a === "--sarif") opts.sarif = argv[++i];
    else if (a === "--markdown") opts.markdown = argv[++i];
    else if (a === "--cyclonedx") opts.cyclonedx = argv[++i];
    else if (a === "--api") opts.api = (argv[++i] ?? opts.api).replace(/\/$/, "");
    else if (a === "--mission") opts.mission = (argv[++i] ?? "").toLowerCase();
    else if (a === "--local") opts.local = true;
    else if (a === "--exclude-scope") opts.excludeScopes.push(...(argv[++i] ?? "").split(",").map((s) => s.trim()).filter(Boolean));
    else if (a === "--show-payload") opts.showPayload = true;
    else if (a === "--no-osv") opts.osv = false;
    else if (a === "-h" || a === "--help") opts.help = true;
    else if (a.startsWith("--")) throw new Error(`unknown option ${a}. Run aisecwatch --help for the options.`);
    else if (PLANNED.includes(a) && opts.files.length === 0) throw new Error(`aisecwatch ${a} is planned and not in this version yet. Run aisecwatch --help for what it does today.`);
    else if (a.trim()) opts.files.push(a);
  }
  if (!(opts.failOn in RANK)) throw new Error(`--fail-on must be one of ${Object.keys(RANK).join(", ")}`);
  if (opts.mission !== null && !MISSIONS.includes(opts.mission)) throw new Error(`--mission must be one of ${MISSIONS.join(", ")}`);
  if (opts.excludeScopes.some((s) => !SCOPE.test(s))) throw new Error("--exclude-scope takes npm scopes such as @acme");
  return opts;
}
