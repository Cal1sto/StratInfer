import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { operation, WorkflowError } from "./runtime.mjs";
import { isWellFormedJsonText } from "./unicode.mjs";

export async function createMcpAdapter({ configPath, python = "python", startupMs = 20_000 } = {}) {
  if (typeof configPath !== "string" || !configPath.trim()) throw new WorkflowError("MCP_CONFIG", "Host MCP config required");
  const worker = spawn(python, [fileURLToPath(new URL("./mcp-gateway.py", import.meta.url)), resolve(configPath)], {
    windowsHide: true, stdio: ["pipe", "pipe", "ignore"], env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
  });
  const pending = new Map();
  let next = 0, closed = false, ready;
  const fault = (code, message) => new WorkflowError(code, message);
  const ended = new Promise(resolveExit => worker.once("close", resolveExit));
  const connection = new Promise((resolveReady, reject) => { ready = { resolve: resolveReady, reject }; });
  const startup = setTimeout(() => ready.reject(fault("MCP_TIMEOUT", "MCP discovery deadline exceeded")), startupMs);
  function fail(error) {
    ready.reject(error);
    for (const waiting of pending.values()) waiting.reject(error);
  }
  worker.once("error", () => fail(fault("MCP_START", "Could not start MCP gateway")));
  worker.once("close", () => fail(fault("MCP_CLOSED", "MCP gateway closed")));
  worker.stdin.on("error", () => fail(fault("MCP_CLOSED", "MCP gateway pipe closed")));
  createInterface({ input: worker.stdout, crlfDelay: Infinity }).on("line", line => {
    try {
      if (Buffer.byteLength(line) > 128 * 1024) throw fault("MCP_PROTOCOL", "MCP gateway frame too large");
      const event = JSON.parse(line);
      if (event.fatal) throw fault("MCP_CONNECT", "Configured MCP gateway failed: " + String(event.fatal).slice(0, 64));
      if (event.ready) { ready.resolve(event.ready); return; }
      const waiting = pending.get(event.id);
      if (!waiting) return;
      if (event.error) waiting.reject(fault("MCP_CALL", "MCP call refused or failed: " + String(event.error).slice(0, 64)));
      else waiting.resolve(event.result);
    } catch { fail(fault("MCP_CONNECT", "MCP gateway refused configuration or returned an invalid frame")); }
  });
  async function close() {
    if (!closed) {
      closed = true;
      worker.stdin.end();
      const timer = setTimeout(() => { if (worker.exitCode === null) worker.kill(); }, 17_000);
      try { await ended; } finally { clearTimeout(timer); }
    }
  }
  let catalog;
  try { catalog = await connection; }
  catch (error) { await close(); throw error; }
  finally { clearTimeout(startup); }

  function call(id, args, signal) {
    if (closed || worker.exitCode !== null) throw fault("MCP_CLOSED", "MCP gateway is unavailable");
    if (!isWellFormedJsonText(args)) throw fault("INVALID_UNICODE", "Invalid Unicode in MCP arguments");
    signal.throwIfAborted();
    const request = ++next, frame = JSON.stringify({ id: request, op: id, arguments: args }) + "\n";
    if (Buffer.byteLength(frame) > 16 * 1024) throw fault("MCP_INPUT_LIMIT", "MCP call exceeds 16 KiB");
    return new Promise((resolveCall, reject) => {
      const abort = () => finish(reject, signal.reason);
      const finish = (callback, value) => {
        pending.delete(request);
        signal.removeEventListener("abort", abort);
        callback(value);
      };
      pending.set(request, { resolve: result => finish(resolveCall, result), reject: error => finish(reject, error) });
      signal.addEventListener("abort", abort, { once: true });
      worker.stdin.write(frame);
    });
  }
  return {
    catalog: structuredClone(catalog),
    extensions: catalog.map(({ id, server, kind, label, keys }) => operation(id,
      `Allowlisted MCP ${kind} ${label} on ${server}${keys.length ? "; arguments: " + keys.join(",") : ""}`,
      { arguments: { type: "object", optional: true } }, ({ arguments: args = {} }, { signal }) => call(id, args, signal))),
    close,
  };
}
