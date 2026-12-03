import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempDisposable, writeFile } from "node:fs/promises";
import { createServer, connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { createWorkflow } from "../index.mjs";
import { createMcpAdapter } from "../mcp-adapter.mjs";

const python = process.env.WORKFLOW_TEST_PYTHON || "python";
const fixture = fileURLToPath(new URL("./mcp-fixture.py", import.meta.url));
const available = spawnSync(python, ["-c", "import mcp, jsonschema, referencing"], { windowsHide: true }).status === 0;
const allow = { tools: ["echo_text"], resources: ["eval://reports/sample"], prompts: ["review"] };

async function configuration(folder, server) {
  const file = join(folder, "mcp.json");
  await writeFile(file, JSON.stringify({ version: 1, servers: [{ id: "fixture", allow, ...server }] }));
  return file;
}

async function exercise(file) {
  const adapter = await createMcpAdapter({ configPath: file, python });
  try {
    assert.equal(adapter.catalog.length, 3);
    assert(!adapter.catalog.some(item => item.label === "not_granted"));
    const engine = createWorkflow({ extensions: adapter.extensions });
    const operation = kind => adapter.catalog.find(item => item.kind === kind).id;
    const steps = [
      { id: "tool", op: operation("tools"), args: { arguments: { text: "Bonjour 🌊" } } },
      { id: "resource", op: operation("resources") },
      { id: "prompt", op: operation("prompts"), args: { arguments: { name: "audit" } } },
    ];
    const value = await engine.run({ version: 1, steps, return: {
      tool: { $ref: "tool.received" }, resource: { $ref: "resource.0.text" }, prompt: { $ref: "prompt.0.data" },
    } });
    assert.deepEqual(value.result, { tool: "Bonjour 🌊", resource: "Résumé des mesures.", prompt: "Data template for audit." });
    const malformed = { version: 1, steps: [{ ...steps[0], args: { arguments: { text: String.fromCharCode(0xdc9d) } } }] };
    await assert.rejects(() => engine.run(malformed), { code: "INVALID_UNICODE" });
    const badType = { version: 1, steps: [{ ...steps[0], args: { arguments: { text: 99 } } }] };
    await assert.rejects(() => engine.run(badType), { code: "MCP_CALL" });
    assert.equal((await engine.run({ version: 1, steps: [steps[0]] })).result.received, "Bonjour 🌊");
  } finally { await adapter.close(); }
}

test("opt-in official MCP client composes tool, resource and prompt using STDIO", { skip: !available, timeout: 50_000 }, async () => {
  await using folder = await mkdtempDisposable(join(tmpdir(), "workflow-mcp-"));
  await exercise(await configuration(folder.path, { transport: "stdio", command: python, args: [fixture, "stdio"] }));
});

test("the same allowlist and type guards work over loopback Streamable HTTP", { skip: !available, timeout: 50_000 }, async () => {
  await using folder = await mkdtempDisposable(join(tmpdir(), "workflow-mcp-http-"));
  const socket = createServer();
  await new Promise(resolve => socket.listen(0, "127.0.0.1", resolve));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const server = spawn(python, [fixture, "streamable-http", String(port)], { windowsHide: true, stdio: "ignore" });
  const stopped = new Promise(resolve => server.once("close", resolve));
  try {
    let ready = false;
    for (let attempt = 0; attempt < 70 && !ready; attempt++) {
      ready = await new Promise(resolve => {
        const client = connect(port, "127.0.0.1");
        client.once("connect", () => { client.destroy(); resolve(true); });
        client.once("error", () => resolve(false));
      });
      if (!ready) await wait(100);
    }
    assert(ready, "MCP HTTP fixture did not listen");
    await exercise(await configuration(folder.path, { transport: "streamable-http", url: `http://127.0.0.1:${port}/mcp` }));
  } finally {
    if (server.exitCode === null) server.kill();
    await stopped;
  }
});
