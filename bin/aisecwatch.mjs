#!/usr/bin/env node
/** The aisecwatch command line. The work is in lib/; this file reads files, writes outputs and sets the exit code. */
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, relative } from "node:path";
import { HELP, parseArgs } from "../lib/options.mjs";
import { discover, isSbom, MAX_BYTES, MAX_FILES, MAX_SBOM_BYTES } from "../lib/discover.mjs";
import { localPayload } from "../lib/local/payload.mjs";
import { failing, toMarkdown, toSarif } from "../lib/report.mjs";
import { clientName, requestAiBom, requestCheck } from "../lib/api.mjs";

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(HELP);
    return 0;
  }
  const files = (opts.files.length ? opts.files : discover((f) => existsSync(f) && statSync(f).isFile())).slice(0, MAX_FILES);
  if (files.length === 0) {
    console.error("No lockfile or manifest found here. Run it in the project folder or name the files, e.g. aisecwatch package-lock.json");
    return 2;
  }
  const read = files.map((f) => {
    const content = readFileSync(f, "utf8");
    const limit = isSbom(f) ? MAX_SBOM_BYTES : MAX_BYTES;
    if (!opts.local && Buffer.byteLength(content) > limit) throw new Error(`${f} is larger than ${limit / 1024 / 1024} MB`);
    return { filename: basename(f), content };
  });

  let payload = read;
  const localNotes = [];
  if (opts.local) {
    const local = localPayload(read, opts.excludeScopes);
    localNotes.push(...local.notes);
    if (!local.document) {
      for (const n of localNotes) console.error(n);
      console.error("Nothing to check: --local found no package it could send.");
      return 2;
    }
    payload = [{ filename: "aisecwatch-local.cdx.json", content: JSON.stringify(local.document) }];
  }
  const body = JSON.stringify({ files: payload, osv: opts.osv, ...(opts.mission ? { mission: opts.mission } : {}) });
  if (opts.showPayload) {
    console.log(JSON.stringify(JSON.parse(body), null, 2));
    for (const n of localNotes) console.error(n);
    return 0;
  }

  const client = clientName(process.env);
  const report = await requestCheck(opts.api, body, client);
  report.notes = [...(report.notes ?? []), ...localNotes];
  const markdown = toMarkdown(report, opts.api);
  console.log(markdown);
  const relFiles = files.map((f) => relative(process.cwd(), f).replace(/\\/g, "/"));
  if (opts.markdown) writeFileSync(opts.markdown, markdown + "\n", { flag: "a" });
  if (opts.json) writeFileSync(opts.json, JSON.stringify(report, null, 2));
  if (opts.sarif) writeFileSync(opts.sarif, JSON.stringify(toSarif(report, relFiles, opts.api), null, 2));
  let outputFailed = false;
  if (opts.cyclonedx) {
    try {
      writeFileSync(opts.cyclonedx, await requestAiBom(opts.api, body, client));
    } catch (e) {
      console.error(e.message);
      outputFailed = true;
    }
  }

  const over = failing(report, opts.failOn);
  if (over.length > 0) {
    console.error(`\n${over.length} advisories at or above "${opts.failOn}".`);
    return 1;
  }
  // A file that was asked for and not written fails the run, so CI does not go on without it.
  return outputFailed ? 2 : 0;
}

// The exit code is set and Node exits on its own: process.exit() while fetch's sockets close can abort on Windows.
main().then(
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    console.error(`The check failed: ${err instanceof Error ? err.message : err}`);
    process.exitCode = 2;
  },
);
