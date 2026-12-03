import { createInterface } from "node:readline";
import { createPrimitives, primitiveError } from "./primitives.mjs";

const primitives = createPrimitives(process.argv[2]);
const tools = primitives.catalog().map(({ id, description, args }) => ({
  name: id.replace(".", "__"), description,
  inputSchema: { type: "object", additionalProperties: false,
    required: Object.entries(args).filter(([, rule]) => !rule.optional).map(([name]) => name),
    properties: Object.fromEntries(Object.entries(args).map(([name, rule]) => [name, {
      ...(rule.type === "json" ? {} : { type: rule.integer ? "integer" : rule.type }),
      ...(rule.enum ? { enum: rule.enum } : {}),
    }])),
  },
}));
const routes = new Map(tools.map(tool => [tool.name, tool.name.replace("__", ".")]));
const write = (id, payload) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, ...payload }) + "\n");
for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  let request;
  try {
    request = JSON.parse(line);
    if (!Object.hasOwn(request, "id")) continue;
    switch (request.method) {
      case "initialize":
        write(request.id, { result: { protocolVersion: request.params.protocolVersion, capabilities: { tools: {} },
          serverInfo: { name: "stratinfer-benchmark-primitives", version: "1.0.0" } } });
        break;
      case "ping":
        write(request.id, { result: {} });
        break;
      case "tools/list":
        write(request.id, { result: { tools } });
        break;
      case "tools/call": {
        const op = routes.get(request.params.name);
        let result;
        try {
          result = await primitives.call(op, request.params.arguments ?? {});
        } catch (error) { result = primitiveError(error); }
        write(request.id, { result: { isError: !result.ok, content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result } });
        break;
      }
      default: write(request.id, { error: { code: -32601, message: "Unknown benchmark MCP method" } });
    }
  } catch {
    write(request?.id ?? null, { error: { code: -32602, message: "Invalid benchmark MCP request" } });
  }
}
