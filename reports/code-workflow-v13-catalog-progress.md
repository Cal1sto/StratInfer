# Code Workflow v13: compact catalog measurement

**Pilot record — 4 December 2026.** This report preserves the token probe and qualification pilot that preceded the now-complete [21,000-execution campaign](code-workflow-v13.md). Pilot figures are not pooled with the full-suite results. See the [case-paired catalog ablation](code-workflow-v13-catalog-ablation.md) for the final full-suite comparison.

[Frozen v12 benchmark and public receipts](https://github.com/Cal1sto/StratInfer/blob/8ce1b771605172dbc8689562c490b8238c42fea9/reports/code-workflow-v12.md) · [Benchmark protocol](../docs/code-workflow-test-protocol.md) · [Planner guide](../docs/code-workflow-qwen-guide.md)

## What Was Compacted

The planner continues to receive all 51 read-only operation IDs and 22 recipe IDs. The full catalog is still the default. The experimental compact form shortens prose, centralizes common snapshot policies, and lets recipes link to the operation that defines their behavior. The registry still provides the same signatures, required and optional arguments, enum values, defaults and validators. Key semantic distinctions are retained, including the text/file distinction, whole-file versus window metrics, explicit snapshot overrides, and ratio scale as an assertion rather than a value inferred from the number of decimal places. Provider descriptions outside the builtin list are passed through as supplied. No role, tool or recipe is dropped.

The system prompt takes 11,555 UTF-8 bytes in the original form and 9,114 in the compact form. Bytes are not tokens.

## Isolated Prompt Cost: Real API Metering

Twenty-one case requests (three per role) were sent to the same local `qwen3.8-flash-next-iq3_s` endpoint with both prompts. The actual request and result contract were identical within each pair. A one-token completion limit isolated first-request input metering; these are not scored workload executions. The numbers are the engine's `usage.prompt_tokens`, not a byte-to-token estimate.

| Metric | Full | Compact | Difference |
|---|---:|---:|---:|
| Prompt tokens, 21 real pairs | 57,271 | 47,968 | −9,303 (−16.24%) |
| Average prompt tokens per request | 2,727.2 | 2,284.2 | **−443.0** |

Every probed request saved 443 first-call input tokens. This is not a guarantee of savings after retries. It does not measure uncached prefill work or changes to decoding energy.

## Live Paired Qualification Pilot

Both planner styles produced **44/44 exact results**, using the same vetted snapshots, model identifier and execution budgets. The full-catalog figures are the earlier v12 live receipts, matched by cohort, manifest, and case identity. The compact path was run live again. All paired calls in this pilot were metered; no failures or retries were removed.

| Role | Exact full / compact | Full input | Compact input | Full output | Compact output |
|---|---:|---:|---:|---:|---:|
| Agent | 6 / 6 | 16,513 | 13,855 | 112 | 112 |
| Research | 3 / 3 | 8,127 | 6,798 | 123 | 123 |
| Analysis | 6 / 6 | 19,106 | 13,656 | 203 | 176 |
| Calculation | 8 / 8 | 35,412 | 25,031 | 337 | 287 |
| OS | 8 / 8 | 21,935 | 18,391 | 205 | 213 |
| Defensive remediation | 4 / 4 | 10,862 | 9,090 | 154 | 154 |
| Read-only coding audit | 3 / 3 | 8,248 | 6,919 | 57 | 57 |
| Additional unseen OS comparisons | 6 / 6 | 16,260 | 27,582 | 648 | 1,380 |
| **Total** | **44 / 44** | **136,463** | **121,322** | **1,839** | **2,502** |

Including every repair turn, the pilot saved **15,141 input tokens (11.10%)**. Output rose by **663 tokens (36.05%)**, with a net saving of **14,478 total tokens (10.47%)**. The six previously unseen OS comparisons stayed exact, but required 12 rather than 6 model calls and used **71.29% more total tokens**. This offsets part of the saving and is a reason to retain the full-catalog fallback. These are targeted and hand-selected cases, not a production distribution.

## Full Comparison and Adoption Gate

- Seven fixed domains, 1,000 cases per domain, separate measured blocks for compact Workflow, MCP STDIO and sequential Qwen at eight clients. The model and sequential control prompts are unchanged. The v13 run is new and separately sealed; old and new records are never merged into one campaign.
- The final export writes the complete mode comparison, redacted case ledger, and a separate v12-full vs v13-compact ablation paired by the 7,000 case identities. Token reporting separates input, output, and total; savings use only pairs that were exact with complete metering, while correctness, latency and board energy include all attempts.
- Do not infer a production improvement or turn a first-call saving into a full-suite result. Retain the full catalog unless the complete result shows that compact preserves exactness. Report impact against MCP and sequential from the v13 campaign independently.

Reproduce the live experiment on the frozen local corpus with `meter-catalog-prompt.mjs` and `launch-catalog-study.ps1` under `services/code-workflow/real-benchmark/`. The candidate is selected explicitly via `--catalog-style compact`.
