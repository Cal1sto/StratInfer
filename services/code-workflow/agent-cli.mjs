#!/usr/bin/env node
import { parseArgs } from "node:util";
import { createWorkflow } from "./index.mjs";
import { createPlanner } from "./planner.mjs";
import { createMcpAdapter } from "./mcp-adapter.mjs";

let adapter;
try {
  const { values } = parseArgs({ options: {
    workspace: { type: "string" }, endpoint: { type: "string" },
    model: { type: "string", default: "qwen3.8-flash-next-iq3_s" }, "mcp-config": { type: "string" }, "catalog-style": { type: "string" },
  } });
  const chunks = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    if (bytes > 256 * 1024) throw Error("Request exceeds 256 KiB");
    chunks.push(chunk);
  }
  const request = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
  if (!request || !["plan", "run", "schedule"].includes(request.action) ||
      !Object.keys(request).every(key => ["action", "request", "input", "resultShape"].includes(key))) throw Error("Expected action: plan, run, or schedule");
  if (values["mcp-config"]) adapter = await createMcpAdapter({ configPath: values["mcp-config"] });
  const runtime = createWorkflow({ workspace: values.workspace ?? process.cwd(), extensions: adapter?.extensions });
  const compiler = createPlanner({ runtime, baseUrl: values.endpoint, model: values.model, catalogStyle: values["catalog-style"] });
  const input = request.input ?? {};
  const planning = await compiler.plan(request.request, { input, resultShape: request.resultShape });
  const { prepared, ...telemetry } = planning;
  const result = request.action === "plan" ? prepared : request.action === "schedule"
    ? compiler.schedule(prepared, input) : (await compiler.run(prepared, input)).result;
  const payload = JSON.stringify({ ok: true, result, telemetry });
  if (Buffer.byteLength(payload) > 256 * 1024) throw Error("Response exceeds 256 KiB");
  process.stdout.write(payload + "\n");
} catch (error) {
  process.stdout.write(JSON.stringify({ ok: false, error: {
    code: error.code ?? "PLANNER_FAILED", message: String(error.message).slice(0, 240),
    ...(error.usage ? { usage: error.usage, attempts: error.attempts } : {}),
  } }) + "\n");
  process.exitCode = 1;
} finally {
  await adapter?.close();
}
