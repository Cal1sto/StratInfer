# Code Workflow v12: seven-role benchmark progress

**Interim report — 3 December 2026.** The full protocol calls for **7,000 distinct cases and 21,000 model executions**, with 1,000 cases per role executed in each of three modes. At this checkpoint, two roles have complete figures. The five other full v12 cohorts are pending; their pilot outcomes are shown separately below. This is not a full-suite result.

[Test protocol](../docs/code-workflow-test-protocol.md) · [Cohorts and sources](../docs/code-workflow-domains.md) · [v11/v12 reliability audit](../docs/code-workflow-audit-v11.md) · [Workflow reference](../docs/code-workflow-reference.md)

## Completed Full Cohorts

These are live Qwen results from `qwen3.8-flash-next-iq3_s` on an RTX 5090 and RTX 4080 SUPER, with eight concurrent clients and one mode measured at a time. The Workflow plan cache was disabled. The same validated case inputs and output contracts were applied to every mode.

| Role | Mode | Exact / attempted | API input tokens | API output tokens | Case p50 | Case p95 | GPU board Wh |
|---|---|---:|---:|---:|---:|---:|---:|
| OS | Code Workflow | 1,000 / 1,000 | 2,743,966 | 24,894 | 7.45 s | 19.22 s | 52.37 |
| OS | MCP STDIO | 1,000 / 1,000 | 2,202,966 | 23,000 | 12.30 s | 12.48 s | 65.23 |
| OS | Sequential Qwen | 1,000 / 1,000 | 2,202,966 | 23,000 | 10.08 s | 12.45 s | 63.75 |
| Calculation | Code Workflow | 1,000 / 1,000 | 4,252,999 | 39,963 | 26.35 s | 29.08 s | 118.15 |
| Calculation | MCP STDIO | 994 / 1,000 | 4,304,177 | 42,273 | 36.47 s | 57.01 s | 214.81 |
| Calculation | Sequential Qwen | 1,000 / 1,000 | 4,168,668 | 41,561 | 36.49 s | 53.38 s | 212.66 |

| Paired comparison | Identical exact, fully metered cases | Workflow input token change | Output token change | Median paired latency change |
|---|---:|---:|---:|---:|
| OS vs MCP STDIO | 1,000 | +24.56% | +8.23% | −2.80 s |
| OS vs Sequential Qwen | 1,000 | +24.56% | +8.23% | −2.76 s |
| Calculation vs MCP STDIO | 994 | +1.09% | −4.20% | −11.61 s |
| Calculation vs Sequential Qwen | 1,000 | +2.02% | −3.85% | −11.90 s |

Workflow used less GPU board energy in these blocks but more input tokens on the exact matched cases. In OS, its median was better but its p95 was worse than both alternatives. These trade-offs matter: “faster in the median” is not “faster under every load,” and fewer tool calls do not necessarily imply fewer model tokens.

All six unsuccessful MCP calculation cases were in the `calculation-change` family and reached the eight-model-call budget. They remain failures. Workflow completed those same six tasks exactly in one model call each. No additional context space or retry allowance was introduced for this comparison.

## Live Pilot Coverage

| Role | Targeted cases per mode | Code Workflow | MCP STDIO | Sequential Qwen |
|---|---:|---:|---:|---:|
| Agent planning | 6 | 6 | 6 | 6 |
| Research screening | 3 | 3 | 3 | 3 |
| Data analysis | 6 | 6 | 6 | 6 |
| Calculation | 8 | 8 | 8 | 8 |
| OS package inspection | 8 | 8 | 8 | 8 |
| Defensive remediation | 4 | 4 | 4 | 4 |
| Read-only code audit | 3 | 3 | 3 | 3 |
| Additional unseen OS package comparisons | 6 | 6 | 6 | 6 |

All 132 pilot executions were exact. The pilot enriched prior failures and separately tested six new OS comparisons; it is not a population accuracy estimate. Pilot rows are not added to the 21,000-outcome suite or used to fill missing full results.

## Scope and Publication Gate

- Research means screening frozen bibliographic records, not live web search. Coding means read-only source audit. Security means defensive patch-deadline triage, not exploit testing or autonomous operations.
- Case latency includes local queueing. Energy covers both GPU boards only; it is not whole-system or wall power. The table prints actual API-reported input and output tokens. All attempted cases, including failures, are counted above.
- The final report is published only after all seven comparable v12 cohorts pass structural verification: 1,000 live outcomes per arm, the same source/prompt/runner fingerprint set, complete energy evidence and a passing test suite. Failures are retained and reported; tool preflight is not a model pass.
- The final public case ledger contains outcomes and numeric metrics. Raw task records, prompts, completions, diagnostic text, local paths and GPU identifiers are not released.
