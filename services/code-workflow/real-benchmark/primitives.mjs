import { builtinOperations } from "../catalog.mjs";
import { workspaceOperations } from "../workspace.mjs";
import { validateArgs, WorkflowError } from "../runtime.mjs";
import { isWellFormedJsonText } from "../unicode.mjs";

export function primitiveError(error) {
  return { ok: false, error: { code: error.code ?? "TOOL_ERROR", message: String(error.message).slice(0, 200) } };
}

export function createPrimitives(workspace) {
  const operations = new Map([...builtinOperations, ...workspaceOperations].map(entry => [entry.id, entry]));
  return {
    catalog: () => [...operations.values()].map(({ id, description, args }) => ({ id, description, args })),
    async call(op, args, activeSignal) {
      const entry = operations.get(op);
      if (!entry) throw new WorkflowError("UNKNOWN_OPERATION", "Unknown primitive");
      if (!isWellFormedJsonText(args)) throw new WorkflowError("INVALID_UNICODE", "Invalid Unicode in tool arguments");
      if (Buffer.byteLength(JSON.stringify(args)) > 256 * 1024) throw new WorkflowError("INPUT_LIMIT", "Tool arguments exceed 256 KiB");
      validateArgs(args, entry.args);
      const deadline = AbortSignal.timeout(10_000), signal = activeSignal ? AbortSignal.any([activeSignal, deadline]) : deadline;
      signal.throwIfAborted();
      const result = await entry.run(args, { workspace, signal });
      signal.throwIfAborted();
      const output = { ok: true, result };
      if (!isWellFormedJsonText(output)) throw new WorkflowError("INVALID_UNICODE", "Invalid Unicode in tool result");
      if (Buffer.byteLength(JSON.stringify(output)) > 64 * 1024) throw new WorkflowError("OUTPUT_LIMIT", "Tool result exceeds 64 KiB");
      return output;
    },
  };
}
