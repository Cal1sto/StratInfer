import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { parseArgs } from "node:util";
import { createWorkflow } from "../index.mjs";
import { createPrimitives } from "./primitives.mjs";
import { openBenchmarkMcp } from "./mcp-transport.mjs";
import { executeReference, loadCorpus, referencePlan, resultDiagnosis, suiteFingerprint } from "./qualification.mjs";

const { values } = parseArgs({ options: {
  manifest: { type: "string" }, workspace: { type: "string" }, output: { type: "string" },
  python: { type: "string", default: "python" }, limit: { type: "string" },
} });
assert(values.manifest && values.workspace && values.output, "Supply --manifest, --workspace, and --output");
const started = performance.now();
const corpus = await loadCorpus({ ...values, limit: values.limit === undefined ? undefined : Number(values.limit) });
const runtime = createWorkflow({ workspace: values.workspace, outputBytes: 64 * 1024 });
const direct = createPrimitives(values.workspace);
const mcp = await openBenchmarkMcp({ workspace: values.workspace, python: values.python, catalog: direct.catalog() });
const exact = { workflow: 0, mcp: 0, sequential: 0 }, faults = [];
let cursor = 0;
try {
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (cursor < corpus.cases.length) {
      mcp.signal.throwIfAborted();
      const item = corpus.cases[cursor++], plan = referencePlan(item.family);
      const arms = {
        workflow: async signal => (await runtime.run(plan, { input: item.input, signal })).result,
        sequential: signal => executeReference(plan, item.input, direct.call, signal),
        mcp: signal => executeReference(plan, item.input, mcp.call, signal),
      };
      await Promise.all(Object.entries(arms).map(async ([arm, execute]) => {
        try {
          const output = await execute(AbortSignal.timeout(20_000));
          const diagnosis = resultDiagnosis(item.expected, output);
          if (diagnosis) faults.push({ case: item.id, arm, code: "REFERENCE_MISMATCH", ...diagnosis });
          else exact[arm]++;
        } catch (error) {
          faults.push({ case: item.id, arm, code: error.code ?? "REFERENCE_ERROR", detail: String(error.message).slice(0, 200) });
        }
      }));
    }
  }));
  mcp.signal.throwIfAborted();
} finally { await mcp.close(); }
const receipt = {
  protocol: "artifact-oracle-v1", domain: corpus.domain, manifestHash: corpus.manifestHash, selectionHash: corpus.selectionHash,
  suiteFingerprint: await suiteFingerprint(), cases: corpus.cases.length, mcpTools: mcp.names.length,
  exact, faults, elapsedMs: Math.round(performance.now() - started),
};
await writeFile(values.output, JSON.stringify(receipt, null, 2) + "\n", { flag: "wx" });
console.log(JSON.stringify({ domain: receipt.domain, cases: receipt.cases, exact, faults: faults.length, elapsedMs: receipt.elapsedMs }));
if (faults.length) process.exitCode = 1;
