# Code Workflow v13 Test Protocol

[Full v13 report](../reports/code-workflow-v13.md) · [Full-to-compact catalog ablation](../reports/code-workflow-v13-catalog-ablation.md) · [Targeted pilot](../reports/code-workflow-v13-catalog-progress.md) · [Dataset definitions](code-workflow-domains.md)

## What Was Tested

The v13 campaign asks two different questions:

1. **Catalog effect on Workflow:** on the same case IDs, does replacing the v12 full catalog with the v13 compact catalog reduce reported tokens without losing exact answers? This compares the two Workflow runs and retains every regression. API input/output counts are directly comparable on metered pairs. Cross-version latency and energy are descriptive because the blocks ran in different sessions.
2. **Choice of execution mode:** on the same v13 campaign and workload, is compact Workflow better than MCP STDIO or sequential direct Qwen? This compares three complete isolated arms. These are execution-design comparisons, not per-token decode or kernel microbenchmarks.

The compact representation keeps all **51 read-only operation IDs and 22 named recipes** visible. Required and optional argument names, types, enums and recipe defaults are preserved; domain constraints are compressed into short descriptions and references to shared snapshot rules. No domain-specific capability filter, shortened user request, changed answer key or new cache was used. Full mode is still the default for the shipping CLI. The live v13 runner explicitly opts into compact.

## 1. Software Checks

Use Node.js 24 and Python with the official Python `mcp` package in the chosen environment. On the release checkout, **63 tests passed with no skips**. That is software verification, separate from the live evaluation.

| Test group | What it verifies |
|---|---|
| Prompt and schema preservation | Full and compact prompts have the same operation and recipe signatures, user-facing input/result contracts, planning rules and evidence requirements. Provider-specific extension descriptions fall back to their original text. |
| Operation and recipe matrix | Every read-only operation gets an exact expected result including via official MCP STDIO; unknown keys, invalid typed controls and unsafe references fail. Registered recipes and expanded examples are checked independently. |
| Planner/runtime | Compact commands bind typed inputs, validate references, respect flow limits, and fail closed on invalid or unsupported plans. Host-only writes, path restrictions, cancellation, and scheduler behavior are checked separately from timed inference. |
| MCP integration | Tests exercise real STDIO and loopback Streamable HTTP through the official client with approved schemas. The timed MCP arm is STDIO only. |
| Corpus, pairing, reporting | Reject tampered source/artifacts, duplicate/mismatched IDs, incomplete or incompatible arms, changed measurement fingerprints, and unsafe public fields. The v12/v13 calculator excludes a failed result from savings, but not from correctness. |

```powershell
node --test --test-reporter=tap 'services/code-workflow/test/*.test.mjs'
node services/code-workflow/examples/reference.mjs --check
```

## 2. First-Request Probe and Qualification Pilot

- **Prompt probe:** send 21 real case requests (three per domain) through the same local `qwen3.8-flash-next-iq3_s` endpoint with both catalog renderings. Within a pair, the user payload and response contract are identical. Use `max_tokens: 1` only in this probe so that collection measures API `usage.prompt_tokens` for the first request. The **443-token** difference per request and **16.24%** aggregate saving are real counter values, not a byte estimate or a score for model output. Input counts are not GPU cache-hit or prefill-work counters.
- **Live pilot:** execute the 44 targeted Workflow cases on their actual tools. Match the v12 role, manifest, selection, case identity, source and reference step count. The cohort covers prior failures and six unseen OS comparisons. The compact pilot passed **44/44 exact**, with every model call metered. The six unseen comparisons each needed a second call: despite smaller prompts, their combined input-plus-output cost rose **71.29%**. Do not pool pilot rows, or the one-token probe, into the full campaign.
- **Admission:** launch the full v13 campaign only after the pilot retains all exact results and complete token metering. This is a gate for benchmarking the candidate, not an automatic production-quality or routing decision.

## 3. Frozen Workloads and Model-Free Preflight

There are **1,000 distinct cases per role**; each case executes once per mode, yielding **21,000 case executions**. Model call counts can exceed case counts because of multi-step sequential calls and bounded repairs.

| Role | Representative acceptance contract |
|---|---|
| Agent | For a dependency graph with a set of completed tasks, return ready IDs and sorted remaining layers; check the specified review threshold if requested. No agents or package installers are launched. |
| Research | Screen local Europe PMC records by year and DOI policy, preserve order, and distinguish count eligible from the truncated list of IDs. No live search or literature synthesis. |
| Analysis | For historical observations and an explicit threshold, return exact count, range, median and inclusive threshold counts. It is not a forecast. |
| Calculation | Compute fixed-point population density or change, preserving the stored scale unless the requested contract provides independent replacement operands. Compare the exact decimal string, including requested precision. |
| OS | Parse pinned Debian package metadata and extract specified fields such as `architecture` and `installedKiB`; this is not live machine state or system administration. |
| Defensive security | Select and sort recorded CISA patch deadlines, including dates on the specified cutoff; no scanning, exploitation, or remediation action. |
| Coding | Obtain provenance, source windows, documentation fields and maintenance markers from pinned public Git artifacts. This measures read-only audit, not patch correctness or CI results. |

Expected results are constructed independently of the model from the frozen source artifacts. Verify source and manifest identity, SHA-256 of copied snapshots or pinned Git blob identity, and the admitted case selection. Execute the exact reference operations through Workflow, the real MCP client and direct dispatch; require **1,000/1,000 reference checks per role per mode** before any live measurement. Preflight results never count toward model exactness.

## 4. Live Experiment and Scoring

| Mode | Runtime behavior | Budget |
|---|---|---|
| Compact Code Workflow | Qwen chooses a named recipe or emits a typed graph; validated operations execute locally. The model does not receive whole intermediate outputs. | At most two planning calls where a bounded repair is allowed. Each response is limited to 800 completion tokens. |
| MCP STDIO | Qwen chooses one next action or returns verified result references. An actual Python MCP client calls the registered read-only tool. | Up to eight turns and 1,600 completion tokens per case. |
| Sequential Qwen | Same prompt, operations, observed tool feedback and turn budget as MCP, without the STDIO transport. | Up to eight turns and 1,600 completion tokens per case. |

All modes use the same local model identifier, temperature zero, the same source inputs and named result contract, and a 240-second case deadline. Use **eight concurrent clients**, run one mode at a time, and disable the Workflow plan cache. This does not imply the serving engine has no internal prefix reuse. Tool names, workspace limits, scalar types, structured shape and references are validated. Tool failures, model decisions, wrong results and budget/time limits remain failed cases; an infrastructure fault aborts the block.

An answer must match the independent expected JSON value exactly: field names, types, arrays and their ordering, and string precision are material. Model results must cite computed values where a result contract requires evidence. An exact formatted number of the wrong type or an invented literal is not a pass. Measurements never award a retry not actually executed by the prescribed protocol.

## 5. Read the Metrics and the Trade-offs

| Metric | Denominator and interpretation |
|---|---|
| Exactness | All 1,000 attempts per mode per role. V13 finished with 7,000/7,000 Workflow, 6,993/7,000 MCP and 6,991/7,000 sequential. In the controls, seven calculation failures were model-budget exhaustion; nine coding failures were case timeouts. |
| Paired input/output/total savings | Compare only the same case IDs that both modes got exact with all calls metered. Add tokens across those pairs before dividing by the summed baseline cost. Show excluded pairs and separate all-attempt totals. Missing counters are never estimated. |
| Latency | P50/P95 include queueing at eight clients. The all-case percentile is recomputed from per-case times, not averaged across roles. A negative paired median latency delta is Workflow faster; the explicit savings tables instead use positive to mean better. |
| Throughput and energy | Sum isolated measured phase seconds and both GPU board cumulative-counter deltas (RTX 5090 and RTX 4080 SUPER). Wh and joules/exact include the cost of failed attempts. The idle-energy estimate is separate; elapsed user wait, CPU, RAM, storage, and AC wall power are not priced or measured. |

**Examples of the trade-offs:** The OS cohort achieved 1,000/1,000 in all arms. Workflow's P50 was **1.58 s** versus **1.98 s** for MCP, but its P95 was **3.68 s** versus **2.10 s**, and GPU energy was **15.41 Wh** versus **14.00 Wh**. In the coding cohort, Workflow reached **1,000/1,000**, saved **18.40% of paired tokens** versus MCP, and used **59.75 Wh** versus **157.36 Wh**. These different outcomes explain why individual tasks should not be routed on the aggregate alone.

**Catalog A/B limitation:** Prompt length and retry count both matter. The narrow first-call probe saved 16.24%; complete Workflow execution saved **22.14% total tokens** over v12 with exactness unchanged. Workflow calls fell from **8,038 to 7,468**. The different measurement sessions prevent attributing a cross-version speed or energy change solely to the shorter catalog. The two live v13 controls are the appropriate comparison for same-campaign energy.

## 6. Reproduce and Inspect

Use the frozen corpus and exact source/workspace copies from the measured campaign. Each domain directory contains `manifest.jsonl` and a `workspace/`; pinned snapshot cohorts also require their associated source seals and archive files. The [corpus builder and scope](code-workflow-domains.md#build-run-and-monitor) describe creating these artifacts. Fetching current material from the published source URLs can produce a new corpus; compare recorded hashes before calling it a reproduction. The release intentionally does not distribute raw workspace files or the independent answer key.

```powershell
$bench = 'services/code-workflow/real-benchmark'
$corpus = 'D:/workflow-frozen'
$run = 'D:/workflow-results/v13'
$public = 'D:/workflow-public/v13'

pwsh -File "$bench/launch-domain-suite.ps1" -CorpusRoot $corpus -OutputRoot $run -Lanes 8 -CatalogStyle compact -PreflightOnly
node "$bench/meter-catalog-prompt.mjs" --corpus $corpus --per-domain 3 --output 'D:/workflow-results/catalog-prompt-meter.json'
pwsh -File "$bench/launch-domain-suite.ps1" -CorpusRoot $corpus -OutputRoot $run -Lanes 8 -CatalogStyle compact
node "$bench/summarize-domains.mjs" --directory $run
node "$bench/export-domain-release.mjs" --corpus $corpus --results $run --output $public
node "$bench/compare-catalog-releases.mjs" --before reports/data --after "$public/data" --probe 'D:/workflow-results/catalog-prompt-meter.json' --report "$public/code-workflow-v13-catalog-ablation.md"
```

Do not run the probe concurrently with an energy-measurement block. Keep the local engine warmed with the expected model and competing GPU workloads off. To reproduce the original admission sequence from the private frozen run directories, see `launch-catalog-study.ps1`; it expects the prior raw pilot receipts in addition to the public summary.

The public [JSON summary](../reports/data/code-workflow-v13-summary.json), [compressed sanitized ledger](../reports/data/code-workflow-v13-cases.jsonl.gz), [prompt probe](../reports/data/code-workflow-v13-prompt-meter.json), and [pilot metrics](../reports/data/code-workflow-v13-pilot.json) expose the measurements without revealing prompts, completions, arbitrary file contents, free-form diagnostics, local paths or GPU UUIDs. The exporter checks one matching manifest/suite identity for every arm, coverage of all 21,000 outcomes, and energy totals before it writes. Do not merge v12 and v13 per-case results into one campaign.

To try the compact planner on a project, pass `--catalog-style compact` to `agent-cli.mjs`, or see the [Qwen integration guide](code-workflow-qwen-guide.md). Keep full mode available for case families where additional repair turns erase the token savings.
