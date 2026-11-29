#!/usr/bin/env node
import { readFile, stat } from "node:fs/promises";
import { parseArgs } from "node:util";
import { createWorkflow } from "./index.mjs";
import { createScheduler } from "./scheduler.mjs";

try {
  const { values } = parseArgs({ options: {
    config: { type: "string" }, state: { type: "string" },
    workspace: { type: "string" }, once: { type: "boolean" },
  } });
  if (!values.config || !values.state || values.state === ":memory:") throw Error("Usage: node scheduler-cli.mjs --config FILE --state SQLITE [--workspace DIR] [--once]");
  const info = await stat(values.config);
  if (!info.isFile() || info.size > 256 * 1024) throw Error("Expected a schedule file no larger than 256 KiB");
  const content = await readFile(values.config);
  if (content.length > 256 * 1024) throw Error("Schedule file exceeds 256 KiB");
  const config = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(content));
  const scheduler = createScheduler({ workflow: createWorkflow({ workspace: values.workspace ?? process.cwd() }), config, stateFile: values.state });
  const abort = new AbortController();
  process.once("SIGINT", () => abort.abort());
  process.once("SIGTERM", () => abort.abort());
  async function report(receipt) {
    process.stdout.write(JSON.stringify(receipt) + "\n");
  }
  try {
    if (values.once) {
      for (const receipt of await scheduler.tick({ signal: abort.signal })) {
        await report(receipt);
        if (receipt.status !== "completed") process.exitCode = 1;
      }
    } else await scheduler.start({ signal: abort.signal, onResult: report });
  } finally { await scheduler.close(); }
} catch (error) {
  process.stderr.write(JSON.stringify({ ok: false, error: { code: error.code ?? "SCHEDULER_FAILED", message: error.message } }) + "\n");
  process.exitCode = 1;
}
