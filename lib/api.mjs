/**
 * The only module that sends anything off the machine: the check request and the AI-BOM request
 * to the AI Sec Watch API. test/structure.test.mjs fails if another module calls fetch.
 */
import { readFileSync } from "node:fs";
import { normalizeReport } from "./schema.mjs";

const VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

/** "action" when the GitHub Action runs the check, "cli" otherwise; the site counts checks by it. */
export const clientName = (env) => (env.AISECWATCH_CLIENT === "action" ? "action" : "cli");

function headers(client) {
  return { "Content-Type": "application/json", "User-Agent": `aisecwatch/${VERSION}`, "x-aisecwatch-client": client };
}

export async function requestCheck(api, body, client) {
  const res = await fetch(`${api}/api/v1/check`, { method: "POST", headers: headers(client), body });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.data) throw new Error(json?.error?.message ?? `the API answered ${res.status}`);
  return normalizeReport(json.data);
}

export async function requestAiBom(api, body, client) {
  const res = await fetch(`${api}/api/v1/check?format=cyclonedx`, { method: "POST", headers: headers(client), body });
  if (!res.ok) throw new Error(`AI-BOM export failed: the API answered ${res.status}`);
  return res.text();
}
