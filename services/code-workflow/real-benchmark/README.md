# Paired Qwen benchmark on real repository artifacts

For the current seven-domain campaign, see the [domain guide](../../../docs/code-workflow-domains.md)
and [test protocol](../../../docs/code-workflow-test-protocol.md). The Git-only
commands below also serve as the source for the campaign's coding cohort.

This suite measures three live inference loops with the same StratInfer
endpoint and Qwen weights. It does not replay a pre-authored baseline plan.

| Arm | What the model sees and does |
|---|---|
| Workflow | The actual Code Workflow planner, no planner cache. It compiles a typed graph from the user request and input shape. The graph runs locally; only its final result is collected. |
| MCP | Qwen decides one primitive call each turn. An official Python MCP client executes the call over STDIO against the same underlying Node operation implementation and returns the tool result into the next model turn. |
| Sequential | Same Qwen decision prompt, result/reference protocol and per-case budget as MCP. Each call uses the local Node primitive directly, without MCP. |

This is an equivalent primitive-tool MCP server. It isolates protocol
transport by keeping the model decision prompt identical to the sequential
arm; it is not a benchmark of StratInfer's native MCP tool-call parser,
cloud MCP integrations or a Qwen backend other than StratInfer.
Neither baseline calls the workflow runtime, planner, recipe library or cache;
they share only the underlying deterministic operations and argument validation.

## Build the corpus and run

Prerequisites: Node 24, Git, Python with the project's MCP dependency, the same
local model, and at least two public GitHub checkouts. Run inside the StratInfer
repository. Use a new output location; the builder will not overwrite artifacts.

```powershell
node services/code-workflow/real-benchmark/corpus.mjs --workspace D:/eval/workspace --manifest D:/eval/manifest.jsonl --source "stratinfer=." --source "strata=D:/checkouts/strata" --source "llama-cpp=D:/checkouts/llama.cpp" --source "deepinfer=D:/checkouts/DeepInfer"
pwsh -File services/code-workflow/real-benchmark/launch.ps1 -RunRoot D:/eval -Lanes 8
node services/code-workflow/real-benchmark/summary.mjs --status --receipts D:/eval/paired.jsonl
```

To measure energy as well, run the same manifest one arm at a time:

```powershell
pwsh -File services/code-workflow/real-benchmark/launch-isolated.ps1 -CorpusRoot D:/eval -OutputRoot D:/eval-isolated -Lanes 8
```

This requires working NVML cumulative energy counters and a warmed model. Keep
other GPU work off the machine. The launcher produces `workflow.jsonl`,
`mcp.jsonl`, and `sequential.jsonl`; only after all three finish are they merged
with per-GPU energy receipts. Consumption is the GPU boards' energy, not
whole-system power. An MCP transport crash stops the run rather than silently
scoring the remaining MCP cases as inaccurate.

The builder reads checked-in blobs from pinned commits, not working-tree edits.
Each outcome has a distinct source artifact, deduplicated by SHA-256. The task
manifest records commit, original path and blob. Requests are practical audit
tasks derived from these real files; they are not collected user messages or
historical issues. Tests include Markdown outlines and citations, exact source
windows, provenance/fingerprints, code maintenance markers and text counts.

The runner rotates mode ordering per artifact, bounds the same Qwen endpoint
and exposes no write, shell or network tools. Model prompt and completion token
counts come from each actual HTTP response. Each case's answer is checked
against a local reference derived without asking an LLM. Accuracy covers all
three arms independently; paired token savings are computed only on answers
that are both exact and fully metered. End-to-end latency includes local queue
wait and is not a standalone GPU throughput result. Cache-disabled planning
makes this different from the earlier repeated synthetic benchmark.

### Reference admission before model inference

The launcher first checks every artifact's Git blob ID and SHA-256. It then
executes a hand-authored reference plan without Qwen in each of the three
paths: workflow runtime, native primitives, and primitives via MCP STDIO.
The reference result must equal the frozen expected value in **each** path.
The resulting `preflight.json` binds the admitted IDs, corpus bytes and runner
code to their hashes. A stale receipt, failed reference, incompatible cohort or
missing inference telemetry stops the comparison. This gate does not require
Qwen to answer correctly; wrong results, invalid decisions, tool execution
errors and budget exhaustion are recorded separately as measured failures.

The file-integrity task expects the original byte count and SHA-256 and the
full line count, not a digest of normalized text. The navigation task expects
the line count of the file, not of the excerpt. Version 5 gives all three arms
the same required result fields and types without exposing expected values.
It adds shared exact-window and word-count primitives: an integer `words`
cannot be filled with an excerpt, and a marker list is not a navigation result.
The planner rejects statically incompatible results and validates runtime output;
the sequential arms validate the result before accepting it. The original
manifest, expected values and exact-match scoring do not change. Start version
5 in a new output directory; do not merge receipts with earlier runs.

`paired.jsonl` is appended as outcomes complete, so progress and evidence
survive interruption. To pause between cases, create an empty
`D:/eval/pause.requested`, wait for the launcher to exit and remove the marker
before running the same command again. A second runner is prevented by a lock.
If a crash leaves a lock, verify the recorded PID has exited before removing
that single stale lock. Once all 3,000 outcomes exist, the report and its JSON
data are generated locally. No final report or percentage is produced from a
pilot. Source artifacts and request references are not uploaded.
