# Code Workflow: recovery and unfamiliar cases

The v6 bibliographic cohort is retained as a historical baseline. Workflow
answered 615 of 1,000 cases exactly; MCP STDIO answered 325 and sequential
direct Qwen answered 351. Workflow failures included object/array and
Boolean/integer mismatches; the two sequential loops often exhausted time
or completion budgets. This is a new protocol, not a rescore of v6.

The v7 pilot isolated the effect of typed replies. Its Workflow regression
arm passed 14/14 cases. Its MCP arm passed 0/14 (12 exhausted the model
budget, two returned wrong results); sequential was not run and v7 was not
promoted. V8 additionally
exposes the same file-bound operations in all three modes. For example,
`research.shortlist_file` passes a validated snapshot to the screening
primitive, with explicitly allowed date, limit or DOI policy overrides.
It does not launch a Workflow recipe, receive the test answer, or access the
network. The compact interface reduces model turns and remains composable.
This changes tool granularity, so v8 is reported separately from v6 and v7.

## Measured v8 regression results

All three modes ran the same 14 selected cases with the local Qwen model and
reported usage for every call. These cases are intentionally biased toward
v6 failures; the table is not an estimate of general accuracy.

| Mode | v6 exact, same IDs | v8 exact | v8 P50 (s) | v8 input tokens | v8 output tokens | v8 GPU (Wh) |
|---|---:|---:|---:|---:|---:|---:|
| Code Workflow | 3/14 | 14/14 | 16.59 | 41,207 | 347 | 1.44 |
| MCP STDIO | 5/14 | 14/14 | 29.18 | 26,167 | 546 | 2.41 |
| Sequential Qwen | 8/14 | 14/14 | 21.69 | 26,167 | 546 | 1.93 |

On this small regression task, Workflow used more input tokens than both
baselines and fewer output tokens. Latency and GPU measurements refer to
these isolated v8 pilot batches, not to the full 1,000-case comparison.

At eight concurrent clients, the separate held-out cohort scored 8/8 for
Workflow, 7/8 for MCP STDIO and 6/8 for sequential Qwen. All three failures
exhausted the turn budget. The failed MCP case passed a separate single-client
replay, which does not replace its original result or prove that concurrency
caused the failure. The eight-client gate remains failed. A separate
two-client run tests the same frozen cases under a different load setting.

## V9 and V10: validate the action, not the model's formatting

Traces from the two-client replay showed the open model switching between
bare JSON and Qwen's standalone `<tool_call>` envelope. A failed reply echoed
into the next prompt could make the loop repeat the same format error. Some
final replies also mixed an `@` reference with unrelated fields. These are
protocol errors, not errors in the numerical or bibliographic primitives.

V9 accepts a single JSON object (bare or in one JSON fence) or a single
standalone native call to a read-only local operation. It normalizes the
command before the existing name, path, argument and result checks. It rejects
surrounding prose, duplicate or reserved keys, malformed Unicode, nested call
envelopes and undeclared arguments. The benchmark's sequential arms cite
successful tool handles for final fields; a syntactically valid literal is
not accepted as evidence. Retries reuse clean history rather than repeating
the rejected reply. Invalid, unsupported and exhausted cases stay in the
accuracy denominator.

The v9 regression Workflow arm passed 12/14. Both remaining failures returned
an array selector on a request for the single named field `ids`. The short
run was paused without replacing any results. V10 can supply that missing
object wrapper only when the selector name and the single required field are
identical. It never renames fields, coerces data or fills a missing value.
The v10 benchmark also requires tool-result references in Workflow plans, not
just in the sequential paths, and retains metering coverage when a later
planner attempt times out.

The live endpoint accepted `response_format: json_schema` in an adversarial
probe, but its local server code uses prompting followed by validation. A
separate raw grammar probe did not constrain this endpoint. We did not change
model settings, restart the service, or claim token-level constrained
decoding. [llama.cpp documents](https://github.com/ggml-org/llama.cpp/blob/master/grammars/README.md)
native grammar support in its own server. [JSONSchemaBench](https://arxiv.org/abs/2501.10868)
evaluates constrained decoding separately from output quality. Valid command
structure does not prove that the correct tool or policy was selected.

The v10 robustness gate reruns 14 regression cases and eight composite
bibliographic cases, then tests six new cases built from 48 historical
[USGS observations](https://earthquake.usgs.gov/fdsnws/event/1/). The latter
compare two inclusive thresholds with different outcomes and no dedicated
recipe. All 28 run through the three actual Qwen paths at both two and eight
concurrent clients, in isolated GPU blocks (168 live outcomes). The campaign
starts the 1,000-case repeat only after 168/168. If it runs, all 3,000 repeat
results must be exact for the research accuracy gate. Neither threshold turns
a pass into a guarantee for future tasks or unknown domains.

```powershell
python services/code-workflow/real-benchmark/build-fresh-holdout.py --output D:/v10-pilot --exclude D:/v6-corpus/analysis/manifest.jsonl
pwsh -File services/code-workflow/real-benchmark/launch-robustness.ps1 -CorpusRoot D:/v10-pilot -FullResearchCorpus D:/v6-corpus/research
```

The pilot root must already contain the frozen `regression`, `held-out`
and `raw` directories from the recovery corpus. Older measurements and traces
are kept in their original run directories and must not be merged into v10.

## Changes at the engine boundary

- All three arms can call the bounded, read-only `files.read_json` primitive.
  It uses workspace path validation and rejects invalid JSON rather than
  guessing its contents.
- Workflow suggests recipes by declared output field names and types, not by
  benchmark identifiers or known answers. The model still selects an operation
  or recipe. An implicit result may omit declared extra fields by name; no
  value is converted, no missing field is invented, and explicit projections
  still undergo type checks. Unknown shapes are checked at execution time.
- MCP STDIO and sequential direct expose the same tool catalog and reference
  protocol. Tool data stays local; the model sees names/types and can request
  a bounded inspection when it needs values. Explicit finalization can
  return named fields from a real tool result without a redundant model turn.
  The MCP client still calls the server through STDIO.
- None of the three receives answer values or a hidden reference plan. A valid
  shape is not sufficient for an exact match; execution values must still
  pass independent structural scoring.

An application can register bounded operations and compose them using
earlier outputs, branches and quality checks. Field compatibility is a
hint, not a promise that an unseen request matches a known operation.
Unsupported or ambiguous tasks should fail explicitly rather than invent data.

## Live gates

1. Reproduce eleven prior Workflow failures across three defect classes,
   plus three working controls, using the original pinned bibliographic data.
2. Separately test eight examples using 48 publication IDs absent from the
   v6 research manifest. Each group contains both DOI-bearing and DOI-free
   records so the policy choices produce different expected counts. These
   require executing two screening policies and
   composing their results; no ready-made recipe for that task is advertised.
3. Before inference, require exact reference outputs through all three tool
   paths on every case. Then run all three real Qwen modes with identical
   case IDs, isolate GPU blocks and keep every failure and usage counter.
4. Advance to the 1,000-case research repeat only if every pilot case is
   exact in each mode. A targeted regression pass is not an estimate of
   production accuracy or unseen-domain coverage.

The full repeat, if admitted, must report accuracy, failures, latency p50/p95,
reported input/output tokens, coverage and GPU board energy. Token savings per
input/output category are compared only on identical, exact, fully metered
pairs. Before expanding or publishing a replacement, set a target per arm,
verify against a fresh external holdout, and preserve failed prior versions.

```powershell
python services/code-workflow/real-benchmark/build-recovery.py --original D:/v6-corpus --output D:/v8-pilot
pwsh -File services/code-workflow/real-benchmark/launch-recovery.ps1 -RecoveryRoot D:/v8-pilot -FullResearchCorpus D:/v6-corpus/research
```
