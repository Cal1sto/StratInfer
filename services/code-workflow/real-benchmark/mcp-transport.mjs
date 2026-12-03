import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

export async function openBenchmarkMcp({ workspace, python = "python", catalog }) {
  const host = spawn(python, [fileURLToPath(new URL("./mcp-client.py", import.meta.url)), process.execPath,
    fileURLToPath(new URL("./mcp-server.mjs", import.meta.url)), workspace],
  { windowsHide: true, stdio: ["pipe", "pipe", "inherit"] });
  let next = 0, ready, closed = false;
  const pending = new Map(), transport = new AbortController();
  const exited = new Promise(resolve => host.once("close", resolve));
  const discovery = new Promise((resolve, reject) => { ready = { resolve, reject }; });
  function fail(error) {
    transport.abort(error);
    ready.reject(error);
    for (const waiting of pending.values()) waiting.reject(error);
  }
  const deadline = setTimeout(() => fail(Error("MCP initialization deadline")), 20_000);
  host.once("error", fail);
  host.once("exit", () => { if (!closed) fail(Error("MCP bridge exited")); });
  host.stdin.on("error", fail);
  createInterface({ input: host.stdout, crlfDelay: Infinity }).on("line", line => {
    try {
      const event = JSON.parse(line);
      if (Array.isArray(event.ready)) { ready.resolve(event.ready); return; }
      const waiting = pending.get(event.id);
      if (!waiting) return;
      if (event.error) fail(Error("MCP protocol failure: " + String(event.error).slice(0, 60)));
      else waiting.resolve(event.result);
    } catch (error) { fail(error); }
  });

  async function close() {
    if (closed) return;
    closed = true;
    host.stdin.end();
    const timer = setTimeout(() => { if (host.exitCode === null) host.kill(); }, 20_000);
    try { await exited; } finally { clearTimeout(timer); }
  }

  let names;
  try {
    names = (await discovery).sort();
    const expected = catalog.map(item => item.id.replace(".", "__")).sort();
    if (JSON.stringify(names) !== JSON.stringify(expected)) throw Error("MCP primitive inventory differs from the direct executor");
  } catch (error) {
    await close();
    throw error;
  } finally { clearTimeout(deadline); }

  function call(op, args, signal) {
    const active = AbortSignal.any([signal, transport.signal]);
    active.throwIfAborted();
    const id = ++next;
    return new Promise((resolve, reject) => {
      const abort = () => done(reject, active.reason);
      function done(callback, value) {
        pending.delete(id);
        active.removeEventListener("abort", abort);
        callback(value);
      }
      pending.set(id, { resolve: value => done(resolve, value), reject: error => done(reject, error) });
      active.addEventListener("abort", abort, { once: true });
      host.stdin.write(JSON.stringify({ id, op, args }) + "\n", error => { if (error) fail(error); });
    });
  }

  return { names, signal: transport.signal, call, close };
}
