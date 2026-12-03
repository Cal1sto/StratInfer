#!/usr/bin/env node
import { createWorkflow, WorkflowError } from "./index.mjs";
import { createMcpAdapter } from "./mcp-adapter.mjs";
import { parseArgs } from "node:util";

let adapter;
try {
  const { values } = parseArgs({ options: { workspace: { type: "string" }, "mcp-config": { type: "string" } } });
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 256 * 1024) throw new WorkflowError("INPUT_LIMIT", "Request exceeds 256 KiB");
    chunks.push(chunk);
  }
  let request;
  try {
    request = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    throw new WorkflowError("INVALID_JSON", "Request must contain valid UTF-8 JSON");
  }
  if (values["mcp-config"]) adapter = await createMcpAdapter({ configPath: values["mcp-config"] });
  const runtime = createWorkflow({ workspace: values.workspace ?? process.cwd(), extensions: adapter?.extensions });
  const response = await runtime.dispatch(request);
  if (Buffer.byteLength(JSON.stringify(response)) > 16 * 1024) throw new WorkflowError("OUTPUT_LIMIT", "Result exceeds 16 KiB; filter the catalog or narrow the return");
  process.stdout.write(JSON.stringify(response) + "\n");
} catch (error) {
  process.stdout.write(JSON.stringify({
    ok: false, error: { code: error.code ?? "WORKFLOW_FAILED", message: (error.message ?? "Workflow failed").slice(0, 240), ...(error.step ? { step: error.step } : {}) },
  }) + "\n");
  process.exitCode = 1;
} finally {
  await adapter?.close();
}
