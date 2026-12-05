# Code Workflow v6 test protocol

For the compact-catalog release, use the [v13 test protocol](code-workflow-v13-test-protocol.md). This page records the earlier design.

This protocol keeps software verification, reference qualification, and live
model evaluation separate. A deterministic tool passing preflight does not
mean Qwen answered correctly. A pilot does not qualify a 1,000-case cohort.
For subsequent protocol recovery and concurrency trials, see the separate
[robustness evidence](code-workflow-recovery.md). Do not combine the versions.

## 1. Software verification

Run `node --test services/code-workflow/test/*.test.mjs` with Node.js 24
and Python available. Install the official Python `mcp` client for the
integration tests; a skipped transport test is not transport qualification.

| Test group | Assertions |
|---|---|
| Operation matrix | Every read-only operation has a positive reference vector and an unknown-argument rejection in Workflow, native dispatch and the real Python MCP STDIO path. |
| Recipes and guarded writes | Every shipped recipe matches an expected result. Host-only writes are checked separately and must refuse a stale digest. |
| Planner and runtime | Wrong field types, unknown operations, malformed references, non-Boolean conditions, limits, cancellation and path escape are rejected. A recipe used as a primitive receives one bounded opportunity to repair. |
| Scheduling | UTC dates, intervals, conditional branches, durable checkpoints and at-most-once reservation are exercised independently of Qwen. |
| MCP transport | STDIO and loopback Streamable HTTP cover approved tools, fixed resources, prompts and argument validation. |
| Corpus and reports | Public-source or artifact tampering, partial or incompatible cohorts, incorrect pair identities and unsafe public export fields are rejected. |

The timed benchmark enables no shell or OS changes, filesystem writes,
arbitrary network calls, or offensive security operations.

## 2. Reference preflight

- Build one 1,000-case manifest per domain, then keep the manifests, upstream
  source snapshots and copied workspace artifacts unchanged. Source origins
  and revisions are recorded. Each selection also has a SHA-256 fingerprint.
- Derive expected answers independently of Qwen: Python standard-library
  calculations for external datasets and independent logic over pinned Git
  blobs for coding. Record expected fields without publishing them in prompts.
- Verify stored Git blob IDs or snapshot digests and each artifact SHA-256.
  Run a trusted reference plan through all three actual tool paths. Require
  exact equality on all 1,000 cases in every path. A mismatch stops admission.
- Hash the runner, planner and operation implementations. Refuse a stale
  oracle receipt, a changed manifest or tool catalog, or a different
  cohort. The three live modes must run the same admitted IDs.

Use `launch-domain-suite.ps1 -PreflightOnly` to verify this stage. A full
seven-domain preflight produces 21,000 model-free reference checks.

## 3. Live scoring and controls

| Arm | Model/tool interaction |
|---|---|
| Code Workflow | Qwen compiles a plan with at most one repair. The runtime executes steps locally and returns the final projection; intermediates are not fed back to Qwen. |
| MCP STDIO | Qwen chooses one call per turn; the official Python MCP client carries the request and puts the tool result into the next prompt. |
| Sequential direct | Same sequential prompts and budgets as MCP STDIO; primitives are called directly without the transport. |

- Use the same checkpoint, endpoint, named inputs and required output
  contract. Run in separate blocks at the same configured concurrency. Use
  temperature zero and disable the workflow plan cache.
- The timed suite uses a 240-second case deadline and allows the sequential
  arms up to eight turns and 1,600 completion tokens per case. Workflow's
  bounded compiler uses a different number of model turns by design.
- Score exact structural equality, including required fields, counts, order
  where part of the contract, and exact decimal strings. Separate incorrect
  results, invalid model decisions, execution errors and exhausted budgets.
  Count these as failed attempts; do not hide them from the denominator.
- A broken MCP session or invalid infrastructure telemetry stops the run.
  Do not substitute scores for cases not measured. Keep per-case and per-GPU
  receipts across a controlled pause, and use a fresh run for a changed suite.

## 4. Read the report

- **Quality:** successes out of 1,000 by mode, domain, family and reference
  step count; failure reasons; both-correct and one-sided paired counts.
- **Time:** case p50/p95 include engine queueing; batch throughput uses
  the measured phase duration. Exact-pair latency delta is Workflow minus
  the baseline, so a negative number favors Workflow.
- **Tokens:** read input/output from the API, preserve call coverage,
  and show absolute counts, saved tokens and savings percentages for
  input, output and the sum, on the same exact and fully metered pairs.
  Across domains, divide summed deltas by summed baseline tokens.
  Keep the all-attempt totals separate: they include available usage
  from failed cases. Missing counters are not estimated, and the API
  counts are not a measurement of uncached prefill work or pricing.
- **GPU energy:** NVML cumulative-counter deltas for the RTX 5090 and RTX
  4080 SUPER, plus a separate board-idle estimate. Raw Wh and joules per
  exact answer include the energy of failures. CPU, RAM and wall power
  are not measured. Do not run competing GPU work during a block.
- **Scope:** see the [domain definitions](code-workflow-domains.md).
  Secondary records can recur, so these are descriptive cohorts, not a
  claim of independent production samples or of statistical significance.

## 5. Publication

The release exporter cross-checks the final 21,000 execution receipts against
the admitted manifests and the measured energy reports. It recalculates
percentiles and paired metrics, then emits an English Markdown report, a JSON
summary and a compressed per-case ledger. The ledger excludes raw records,
prompts, completions, free-form diagnostics, local paths and GPU UUIDs.

~~~powershell
node services/code-workflow/real-benchmark/export-domain-release.mjs --corpus D:/workflow-data --results D:/workflow-results --output D:/public-report
~~~

The optional `publish-domain-release.ps1` wrapper adds a GitHub release gate:
the existing StratInfer benchmark branch must match the reviewed commit, the
selected Code Workflow files must remain unchanged, the index must have no
pre-existing staged changes, and the test suite must pass before publication.
It never force-pushes or adds unrelated files.
