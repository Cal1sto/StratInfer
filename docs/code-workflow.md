# StratInfer Code Workflow

Code Workflow is an offline, dependency-free Node.js 24 library, with a JSON CLI.
An agent selects a recipe or submits a bounded plan. Intermediate outputs stay in
the process rather than being sent through the language model between operations.
The workflow returns only the values explicitly selected in the final projection.
There is no inference call, network connection, or MCP server in the direct path.

- [Handbook: compose, schedule, troubleshoot and maintain workflows](code-workflow-handbook.md)
- [Complete reference: snippets, recipes and runnable workflows](code-workflow-reference.md)
- [Qwen guide: select a capability and emit a compact draft](code-workflow-qwen-guide.md)
- [Qwen learning design: verified reuse, training and qualification](code-workflow-qwen-learning.md)

See the [v13 compact-catalog report](../reports/code-workflow-v13.md), its
[test and reproduction protocol](code-workflow-v13-test-protocol.md), the
[seven-domain evaluation](code-workflow-domains.md), and the earlier
[test protocol](code-workflow-test-protocol.md) for benchmark scope and reproduction.

## Use from the repository

```powershell
'{"action":"recipes"}' | node services/code-workflow/cli.mjs
'{"action":"catalog","domain":"files","detail":true}' | node services/code-workflow/cli.mjs
'{"action":"recipe","name":"docs.review","input":{"path":"README.md"}}' | node services/code-workflow/cli.mjs
'{"action":"recipe","name":"repo.triage","input":{"path":"scripts","query":"timeout"}}' | node services/code-workflow/cli.mjs
```

Pass `--workspace DIR` to select a project root from the CLI host. The JSON
request cannot change the root or enable writes. In an embedded agent, call
`createWorkflow({workspace})` once and use `dispatch()`, `run()` or
`runRecipe()` without starting a subprocess per request.

## Compile a workflow with the StratInfer model

Run the local engine, then send a natural-language request to the agent CLI.
The service speaks the local OpenAI-compatible endpoint (by default
`http://127.0.0.1:11441`) and does not enable native MCP for the planning call.

```powershell
'{"action":"plan","request":"Read path and produce a Markdown outline.","input":{"path":"README.md"}}' | node services/code-workflow/agent-cli.mjs
'{"action":"run","request":"Add left and right and check whether the sum reaches 8. Return only sum and passed.","input":{"left":5,"right":3}}' | node services/code-workflow/agent-cli.mjs
```

- `plan` returns the validated plan or recipe binding, without running it.
  `run` explicitly executes a plan in the read-only local runtime and returns
  only its final projection. `schedule` exports a validated configuration for
  host review, never a daemon installation or automatic job.
- Bind task data in `input`; its schema is shown to the model but values stay
  with the executor. Values typed into the natural-language question are of
  course sent to the model. Both the original and repaired prompts are bounded.
- The planner prefers a named recipe when it fits. Otherwise it emits numbered
  compact steps with dependencies, conditions and optional delays; the compiler
  expands and validates them before running any operations. It retries an invalid
  plan at most once, and reports actual model usage when provided by the engine.
- Long-running single-user agents can reuse `createPlanner({runtime, model,
  cacheEntries: 128})`. The opt-in cache is limited to that planner instance
  and keyed by exact request plus input shape. It revalidates and rebinds the
  plan for each new input, including scheduled IDs and UTC timestamps. Disable
  cache or create separate instances for independent trust scopes.
- This extends the engine at the client boundary; it does not fine-tune model
  weights or permit arbitrary generated code. An unrepresentable request must
  remain unsupported until a trusted operation or provider is registered.

### Compose a workflow

```json
{
  "action": "run",
  "input": {"path": "README.md"},
  "plan": {
    "version": 1,
    "steps": [
      {"id": "source", "op": "files.read", "args": {"path": {"$ref": "input.path"}, "lines": 250}},
      {"id": "outline", "op": "docs.outline", "args": {"text": {"$ref": "source.text"}}}
    ],
    "return": {"headings": {"$ref": "outline"}, "totalLines": {"$ref": "source.totalLines"}}
  }
}
```

- References can select an earlier step, request input, nested fields and array indexes.
  Forward references fail. Wrap data containing literal `$ref` markers in
  `{"$literal": ...}` when it is written directly into a plan.
- Optional `when` must resolve to a Boolean. A skipped step produces `null`
  and does not wait. Combine `logic.compare`, `logic.all`, `logic.any` and
  `logic.not` for gates and alternate branches.
- Use `afterMs` on a step to delay it after its condition passes, or compose a
  standalone `time.wait` step. Both use the workflow's cancellable deadline.
  Without `return`, only the last step result is returned. `trace: true` adds
  step IDs and sizes, never intermediate content.
- Use `action: "validate"` with the same `plan` to check structure, operation
  names and static arguments without executing anything. Dynamic values are
  checked when resolved. CLI failures return a compact JSON error and a nonzero
  exit code.

## Schedule compound workflows

A host can run a validated schedule from a JSON file, with an explicit SQLite
ledger. For example, check a local threshold every 15 minutes during a UTC window.
This standalone example uses a fixed score; in production replace the first
step with a local file read and parse, or a trusted registered data adapter. A
complete repository example lives in
[`examples/repo-review.schedule.json`](../services/code-workflow/examples/repo-review.schedule.json).

```json
{
  "version": 1,
  "schedules": [{
    "id": "quality-check",
    "at": "2030-01-01T08:00:00Z",
    "everyMs": 900000,
    "until": "2030-01-01T18:00:00Z",
    "input": {"score": 92},
    "plan": {
      "version": 1,
      "steps": [
        {"id": "ok", "op": "logic.compare", "args": {"operator": "gte", "left": {"$ref": "input.score"}, "right": 90}},
        {"id": "report", "op": "quality.equal", "when": {"$ref": "ok"}, "afterMs": 250, "args": {"left": true, "right": true}}
      ],
      "return": {"ready": {"$ref": "ok"}, "report": {"$ref": "report"}}
    }
  }]
}
```

```powershell
node services/code-workflow/scheduler-cli.mjs --config schedules.json --state workflow-state.sqlite --once
node services/code-workflow/scheduler-cli.mjs --config schedules.json --state workflow-state.sqlite --workspace .
```

- Use `at` alone for a one-shot, or add `everyMs` for a recurrence from 1 second
  to 30 days. Use UTC and replace the example dates with the desired window.
  A schedule can also invoke a named recipe with `recipe` instead of `plan`.
- `--once` checks due work and exits, suitable for Windows Task Scheduler or
  another host supervisor. Without it, the process polls until stopped. No
  service, timer or job is installed automatically.
- After a pause the scheduler runs only the latest due slot, and does not
  start expired recurring schedules. A durable slot is claimed before it runs
  and is not silently replayed on restart. This favors at-most-once attempts:
  a crash after claiming a slot can lose that run. Keep stable schedule IDs and
  reuse the same state file; assign a new ID to deliberately reset history.
- Embedded hosts can import `createScheduler` from `scheduler.mjs`. The SDK can
  use an in-memory ledger for tests, or a persistent file for operations.
  Scheduling is not exposed through the MCP compatibility facade.

## Coverage

See the [coverage and measurement matrix](code-workflow-coverage.md) for
what is native, delegable to explicitly approved MCP servers, or unmeasured.

| Agent activity | Direct capabilities and recipes |
|---|---|
| Explore a repository | Bounded listing, literal search, paged reading, extension inventory, TODO/FIXME/HACK review |
| Edit source | Text replacement and comparison in memory; optional host-authorized, digest-checked replacement of an existing workspace text file |
| Understand documentation and research notes | Markdown headings, cited URL extraction without fetching, word and line counts |
| Work with tables and structured data | CSV/TSV, JSON, columns, projections, filtering, frequencies and statistics |
| Calculate and convert | Arithmetic, ISO UTC intervals, length, mass, time and storage units |
| Prepare work for several agents | Dependency-ready task layers, validation of missing dependencies and cycles |
| Automate checks | UTC one-shot and recurring schedules, durable slot claims, conditional branches and cancellable timers |
| Inspect media and reports | PNG dimensions and WAV header metadata, including duration for PCM/float WAV |
| Qualify changes and datasets | SHA-256, equality checks, assertions, binary accuracy/precision/recall/F1 |

For external accounts, network search, complete document rendering, GPU inference
and other application-specific work, register a trusted host adapter. This
library does not simulate those services or claim to replace their authorization
and state. Existing agents restricted to MCP can use the single optional
`code_workflow` facade in `tools/stratinfer_fastmcp.py`; no MCP is needed
for agents that can use the SDK or CLI. Set `STRATINFER_MCP_WORKFLOW_ONLY=1`
in that server's environment to publish only the facade's schema. Omit the flag
to keep the legacy runtime, Git and memory tools alongside it. This flag does
not alter other MCP servers or StratInfer's native agent configuration.

## Add an operation with the SDK

```js
import { createWorkflow, operation } from "./services/code-workflow/index.mjs";

const workflow = createWorkflow({
  workspace: process.cwd(),
  extensions: [
    operation("project.review_score", "Normalize a score to a percent",
      { score: { type: "number", min: 0, max: 1 } },
      ({ score }) => Math.round(score * 100)),
  ],
});
const report = await workflow.run({
  version: 1,
  steps: [{ id: "score", op: "project.review_score", args: { score: 0.87 } }],
});
```

Extensions are trusted JavaScript registered by the host, not installed or
supplied by workflow JSON. Pass the provided abort signal to async adapters;
the deadline does not forcibly stop trusted code that ignores it. If enabling
`allowWrite: true` in the SDK, first use `files.fingerprint` and pass its
digest as `expectedSha256` to `files.write_text`. Writes are per-file, not a
transaction across steps. The CLI and MCP facade do not register writes.

## Limits and measurements

The runner executes at most 32 sequential steps. The CLI limits input to 256 KiB,
aggregate intermediates to 256 KiB, and output to 16 KiB. The default workflow
deadline is 10 seconds. Paths are relative to the configured workspace, with no
parent traversal, symlinks/junctions or hidden paths; recognized secret filenames
are also excluded. Use a dedicated workspace for agents when possible: filename
rules do not detect all secrets in file contents, and the runner is not an OS
sandbox for a hostile filesystem or untrusted custom adapters.

```powershell
node --test services/code-workflow/test/workflow.test.mjs services/code-workflow/test/scheduler.test.mjs
node services/code-workflow/benchmark.mjs
```

On the bundled 200-row CSV benchmark, three separate visible requests and their
responses exchanged **28,310 UTF-8 JSON bytes**. The equivalent named recipe
exchanged **4,688 bytes** in one call (**83.44% less**) and returned identical
statistics. This is a deterministic fixture measuring JSON traffic, not a
measurement of model tokens or end-to-end model latency. Actual savings depend on
how much intermediate data would otherwise be exposed.

### Re-run the model qualification

See the [1,000-case report and receipts](../reports/code-workflow-qualification-2026-11-29.md)
for measured behavior, including cases where planning adds cost.

```powershell
node services/code-workflow/qualification.mjs --output cases.jsonl --wire synthetic-wire.jsonl --lanes 8
python services/code-workflow/tokenize-qualification.py --strata-source D:/Strata --tokenizer D:/pack/tokenizer --wire synthetic-wire.jsonl --output exact-tokens.jsonl
node services/code-workflow/summarize-qualification.mjs cases.jsonl exact-tokens.jsonl
```

The corpus uses 25 fixed workflow families over 40 changing fixtures, including
English, French, conditional branches and real scheduler execution on a virtual
clock. A reference plan is authored for each case. The runner records exact
output equality, model tokens credited by the engine, compile/execution times
and cache hits separately. The optional synthetic wire fixture contains only
generated test data and can be independently tokenized with the model's actual
BPE. The reference baseline replays separate tool calls; it is not a second
live model implementation or a hardware power benchmark.
