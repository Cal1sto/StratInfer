#!/usr/bin/env node
import { createWorkflow, WorkflowError } from "./index.mjs";

try {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== "--workspace" || !args[1])) throw new WorkflowError("USAGE", "Usage: node cli.mjs [--workspace DIR]; send a JSON request on stdin");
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
  const runtime = createWorkflow({ workspace: args[1] ?? process.cwd() });
  const response = await runtime.dispatch(request);
  if (Buffer.byteLength(JSON.stringify(response)) > 16 * 1024) throw new WorkflowError("OUTPUT_LIMIT", "Result exceeds 16 KiB; filter the catalog or narrow the return");
  process.stdout.write(JSON.stringify(response) + "\n");
} catch (error) {
  process.stdout.write(JSON.stringify({
    ok: false, error: { code: error.code ?? "WORKFLOW_FAILED", message: (error.message ?? "Workflow failed").slice(0, 240), ...(error.step ? { step: error.step } : {}) },
  }) + "\n");
  process.exitCode = 1;
}
