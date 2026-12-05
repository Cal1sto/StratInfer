# Code Workflow v13: seven-domain benchmark

21,000 measured executions across 7,000 frozen cases. Each case ran through the same three modes.

[v13 test protocol](../docs/code-workflow-v13-test-protocol.md) · [Full vs. compact catalog](code-workflow-v13-catalog-ablation.md) · [Datasets and scope](../docs/code-workflow-domains.md) · [Summary data](data/code-workflow-v13-summary.json) · [Case metrics (gzip)](data/code-workflow-v13-cases.jsonl.gz)

## Overall results

| Mode | Exact / attempted | Accuracy | P50 (s) | P95 (s) | Batch time (h) | GPU energy (Wh) | J / exact |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Code Workflow | 7,000 / 7,000 | 100% | 5.9 | 20.46 | 1.76 | 292.4 | 150.38 |
| MCP STDIO | 6,993 / 7,000 | 99.9% | 9.06 | 28.66 | 3.18 | 574.8 | 295.91 |
| Sequential Qwen | 6,991 / 7,000 | 99.87% | 8.98 | 28.6 | 3.19 | 575.16 | 296.18 |

Overall figures weight the seven equal-size cohorts equally. Overall latency percentiles are calculated from individual cases, not averages of per-domain percentiles.

## Token usage across all domains

| Mode | Metered / total Qwen calls | Reported input tokens | Reported output tokens |
| --- | --- | --- | --- |
| Code Workflow | 7,468 / 7,468 | 17,068,197 | 194,103 |
| MCP STDIO | 8,242 / 8,245 | 17,979,554 | 199,032 |
| Sequential Qwen | 8,215 / 8,221 | 17,919,821 | 199,174 |

The totals above include available usage from both successful and failed attempts. The paired comparison below uses only identical case IDs answered exactly with all calls metered in both modes. Cohorts can differ by baseline; global savings divide summed token deltas by summed baseline tokens, not by an average of domain percentages.

| Baseline | Paired cases | Token type | Workflow | Baseline tokens | Tokens saved | Savings |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 6,993 | input | 17,052,282 | 17,903,763 | 851,481 | 4.76% |
| MCP STDIO | 6,993 | output | 193,940 | 198,579 | 4,639 | 2.34% |
| MCP STDIO | 6,993 | total | 17,246,222 | 18,102,342 | 856,120 | 4.73% |
| Sequential Qwen | 6,991 | input | 17,047,683 | 17,859,025 | 811,342 | 4.54% |
| Sequential Qwen | 6,991 | output | 193,917 | 198,399 | 4,482 | 2.26% |
| Sequential Qwen | 6,991 | total | 17,241,600 | 18,057,424 | 815,824 | 4.52% |

## Gains and losses against the live v13 controls

Positive values mean Workflow uses less time, fewer tokens or less board energy. Negative values are regressions. Time and energy include all attempts; token comparisons use only exact, fully metered pairs.

| Baseline | Additional exact cases | Batch time saved | P95 saved | GPU board energy saved | Input tokens saved | Output tokens saved | Total tokens saved |
| --- | --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 7 | 44.83% | 28.61% | 49.13% | 4.76% | 2.34% | 4.73% |
| Sequential Qwen | 9 | 44.85% | 28.46% | 49.16% | 4.54% | 2.26% | 4.52% |

| Role | Token saving vs MCP | Token saving vs direct | GPU saving vs MCP | GPU saving vs direct | P95 saving vs MCP | P95 saving vs direct |
| --- | --- | --- | --- | --- | --- | --- |
| Agent planning | -3.95% | -3.95% | 14.11% | 11.39% | -23.32% | -15.13% |
| Bibliographic screening | -6.04% | -6.04% | 51.93% | 52.53% | 37.03% | 37.07% |
| Data analysis | -7.78% | -7.79% | 37.45% | 36.86% | 25.52% | 25.46% |
| Fixed-point calculation | 22.08% | 21.56% | 47.45% | 47.12% | 43.34% | 43.24% |
| OS package inspection | -4.52% | -4.52% | -10.07% | -13.12% | -75.51% | -81.49% |
| Defensive remediation | -4.86% | -4.87% | 43.08% | 43.03% | 27.14% | 26.97% |
| Read-only code audit | 18.4% | 18.07% | 62.03% | 62.28% | 84.33% | 84.69% |

**Measured trade-offs against both controls.** At least the same exactness with lower total tokens, P95 and GPU energy: Fixed-point calculation, Read-only code audit. Higher paired token cost: Agent planning, Bibliographic screening, Data analysis, OS package inspection, Defensive remediation. Slower P95: Agent planning, OS package inspection. Higher GPU energy: OS package inspection.

These gains describe end-to-end execution on the benchmark, not acceleration of neural decoding or a universal API cost reduction. For the catalog-only token comparison and the targeted unseen-OS exception, see the [ablation](code-workflow-v13-catalog-ablation.md) and [pilot](code-workflow-v13-catalog-progress.md).

## Measurement conditions

- Model: `qwen3.8-flash-next-iq3_s`; execution protocol: `artifact-paired-v13`.
- 8 clients per mode; modes ran in separate GPU measurement blocks. Workflow plan cache disabled. Workflow used the compact catalog; the MCP and sequential prompts were unchanged.
- Engine requests use temperature zero. Sequential modes have at most 8 turns, 1,600 completion tokens and 240 seconds per case. Workflow allows one repair of an invalid plan; this compares execution designs, not equal model-call counts.
- Source, prompt and suite fingerprints are listed in the summary JSON. Every cohort passed exact three-path preflight qualification before inference.
- GPU energy is the sum of board counters, including failed cases; CPU, RAM, storage and wall power are unmeasured. The idle estimate is reported separately in the JSON.
- Input and output tokens are the API prompt and completion counters. Missing usage is never imputed. These are not measurements of uncached GPU prefill work or pricing. Latency includes local queueing.

## Per-domain results

| Domain | Mode | Exact | P50 (s) | P95 (s) | Cases / hour | GPU energy (Wh) | J / exact |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Agent planning | Code Workflow | 1000 / 1000 | 1.64 | 2.4 | 16,258.5 | 11.86 | 42.71 |
| Agent planning | MCP STDIO | 1000 / 1000 | 1.89 | 1.94 | 14,647.2 | 13.81 | 49.73 |
| Agent planning | Sequential Qwen | 1000 / 1000 | 1.89 | 2.08 | 15,173.9 | 13.39 | 48.2 |
| Bibliographic screening | Code Workflow | 1000 / 1000 | 10.74 | 13.41 | 2,650.8 | 62.09 | 223.51 |
| Bibliographic screening | MCP STDIO | 1000 / 1000 | 20.93 | 21.3 | 1,375.1 | 129.16 | 464.99 |
| Bibliographic screening | Sequential Qwen | 1000 / 1000 | 21.23 | 21.32 | 1,361 | 130.78 | 470.82 |
| Data analysis | Code Workflow | 1000 / 1000 | 3.79 | 7.03 | 6,736.7 | 26.06 | 93.83 |
| Data analysis | MCP STDIO | 1000 / 1000 | 6.67 | 9.44 | 4,434.6 | 41.67 | 150.02 |
| Data analysis | Sequential Qwen | 1000 / 1000 | 6.66 | 9.43 | 4,485 | 41.28 | 148.62 |
| Fixed-point calculation | Code Workflow | 1000 / 1000 | 12.28 | 22.97 | 1,831.4 | 87.78 | 316.01 |
| Fixed-point calculation | MCP STDIO | 996 / 1000 | 26.35 | 40.54 | 1,078.3 | 167.05 | 603.8 |
| Fixed-point calculation | Sequential Qwen | 997 / 1000 | 26.21 | 40.47 | 1,084 | 165.99 | 599.36 |
| OS package inspection | Code Workflow | 1000 / 1000 | 1.58 | 3.68 | 12,917.7 | 15.41 | 55.49 |
| OS package inspection | MCP STDIO | 1000 / 1000 | 1.98 | 2.1 | 14,087.5 | 14 | 50.42 |
| OS package inspection | Sequential Qwen | 1000 / 1000 | 1.96 | 2.03 | 14,620.2 | 13.63 | 49.06 |
| Defensive remediation | Code Workflow | 1000 / 1000 | 3.69 | 9.32 | 5,880 | 29.44 | 106 |
| Defensive remediation | MCP STDIO | 1000 / 1000 | 6.92 | 12.79 | 3,543.5 | 51.73 | 186.23 |
| Defensive remediation | Sequential Qwen | 1000 / 1000 | 6.9 | 12.76 | 3,564.1 | 51.68 | 186.06 |
| Read-only code audit | Code Workflow | 1000 / 1000 | 10.84 | 13.38 | 2,659.3 | 59.75 | 215.08 |
| Read-only code audit | MCP STDIO | 997 / 1000 | 19.39 | 85.43 | 1,132.8 | 157.36 | 568.21 |
| Read-only code audit | Sequential Qwen | 994 / 1000 | 19.14 | 87.42 | 1,123.1 | 158.4 | 573.69 |

### Agent planning

Manifest SHA-256: `54964db914a60d138b27333115606b1fe002063545c900720d3eedd504b802a9`.

| Mode | Qwen calls | Metered calls | Input tokens | Output tokens | Tool calls | Tool payload (KiB) | Errors |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Code Workflow | 1,000 | 1,000 | 2,298,750 | 19,292 | 1,000 | 315.52 | None |
| MCP STDIO | 1,000 | 1,000 | 2,205,750 | 24,250 | 1,000 | 425.36 | None |
| Sequential Qwen | 1,000 | 1,000 | 2,205,750 | 24,250 | 1,000 | 425.36 | None |

| Workflow vs. | Both exact | Workflow only | Baseline only | Neither | Fully metered pairs | Median paired latency delta (s) |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 1000 | 0 | 0 | 0 | 1000 | -0.26 |
| Sequential Qwen | 1000 | 0 | 0 | 0 | 1000 | -0.26 |

| Baseline | Paired cases | Token type | Workflow | Baseline tokens | Tokens saved | Savings |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 1,000 | input | 2,298,750 | 2,205,750 | -93,000 | -4.22% |
| MCP STDIO | 1,000 | output | 19,292 | 24,250 | 4,958 | 20.45% |
| MCP STDIO | 1,000 | total | 2,318,042 | 2,230,000 | -88,042 | -3.95% |
| Sequential Qwen | 1,000 | input | 2,298,750 | 2,205,750 | -93,000 | -4.22% |
| Sequential Qwen | 1,000 | output | 19,292 | 24,250 | 4,958 | 20.45% |
| Sequential Qwen | 1,000 | total | 2,318,042 | 2,230,000 | -88,042 | -3.95% |

| Case family | Code Workflow | MCP STDIO | Sequential Qwen |
| --- | --- | --- | --- |
| `agent-gated` | 250 / 250 | 250 / 250 | 250 / 250 |
| `agent-preparation` | 500 / 500 | 500 / 500 | 500 / 500 |
| `agent-preparation-focused` | 250 / 250 | 250 / 250 | 250 / 250 |

### Bibliographic screening

Manifest SHA-256: `8f682ad5df5424ea0ca42d8c4850f08e97957672db9fed2675673b348c807cc5`.

| Mode | Qwen calls | Metered calls | Input tokens | Output tokens | Tool calls | Tool payload (KiB) | Errors |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Code Workflow | 1,000 | 1,000 | 2,271,994 | 36,509 | 1,000 | 66.99 | None |
| MCP STDIO | 1,000 | 1,000 | 2,153,994 | 23,000 | 1,000 | 108.34 | None |
| Sequential Qwen | 1,000 | 1,000 | 2,153,994 | 23,000 | 1,000 | 108.34 | None |

| Workflow vs. | Both exact | Workflow only | Baseline only | Neither | Fully metered pairs | Median paired latency delta (s) |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 1000 | 0 | 0 | 0 | 1000 | -10.19 |
| Sequential Qwen | 1000 | 0 | 0 | 0 | 1000 | -10.47 |

| Baseline | Paired cases | Token type | Workflow | Baseline tokens | Tokens saved | Savings |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 1,000 | input | 2,271,994 | 2,153,994 | -118,000 | -5.48% |
| MCP STDIO | 1,000 | output | 36,509 | 23,000 | -13,509 | -58.73% |
| MCP STDIO | 1,000 | total | 2,308,503 | 2,176,994 | -131,509 | -6.04% |
| Sequential Qwen | 1,000 | input | 2,271,994 | 2,153,994 | -118,000 | -5.48% |
| Sequential Qwen | 1,000 | output | 36,509 | 23,000 | -13,509 | -58.73% |
| Sequential Qwen | 1,000 | total | 2,308,503 | 2,176,994 | -131,509 | -6.04% |

| Case family | Code Workflow | MCP STDIO | Sequential Qwen |
| --- | --- | --- | --- |
| `research-screening` | 666 / 666 | 666 / 666 | 666 / 666 |
| `research-screening-focused` | 334 / 334 | 334 / 334 | 334 / 334 |

### Data analysis

Manifest SHA-256: `7b0c9f80b459550bab5c250971a094fe9804c508d6026e50e7ccbe6da6448274`.

| Mode | Qwen calls | Metered calls | Input tokens | Output tokens | Tool calls | Tool payload (KiB) | Errors |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Code Workflow | 1,028 | 1,028 | 2,353,732 | 25,666 | 1,000 | 63.13 | None |
| MCP STDIO | 1,000 | 1,000 | 2,182,974 | 24,570 | 1,000 | 120.15 | None |
| Sequential Qwen | 1,000 | 1,000 | 2,182,974 | 24,560 | 1,000 | 120.12 | None |

| Workflow vs. | Both exact | Workflow only | Baseline only | Neither | Fully metered pairs | Median paired latency delta (s) |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 1000 | 0 | 0 | 0 | 1000 | -2.3 |
| Sequential Qwen | 1000 | 0 | 0 | 0 | 1000 | -2.32 |

| Baseline | Paired cases | Token type | Workflow | Baseline tokens | Tokens saved | Savings |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 1,000 | input | 2,353,732 | 2,182,974 | -170,758 | -7.82% |
| MCP STDIO | 1,000 | output | 25,666 | 24,570 | -1,096 | -4.46% |
| MCP STDIO | 1,000 | total | 2,379,398 | 2,207,544 | -171,854 | -7.78% |
| Sequential Qwen | 1,000 | input | 2,353,732 | 2,182,974 | -170,758 | -7.82% |
| Sequential Qwen | 1,000 | output | 25,666 | 24,560 | -1,106 | -4.5% |
| Sequential Qwen | 1,000 | total | 2,379,398 | 2,207,534 | -171,864 | -7.79% |

| Case family | Code Workflow | MCP STDIO | Sequential Qwen |
| --- | --- | --- | --- |
| `analysis-distribution` | 666 / 666 | 666 / 666 | 666 / 666 |
| `analysis-distribution-focused` | 334 / 334 | 334 / 334 | 334 / 334 |

### Fixed-point calculation

Manifest SHA-256: `f959062c019f7563345a6b4c833bfb96d743bda780810d152c605ed8d0ea22d1`.

| Mode | Qwen calls | Metered calls | Input tokens | Output tokens | Tool calls | Tool payload (KiB) | Errors |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Code Workflow | 1,440 | 1,440 | 3,279,127 | 37,793 | 1,440 | 36.92 | None |
| MCP STDIO | 1,958 | 1,958 | 4,279,208 | 42,151 | 1,819 | 202.42 | `MODEL_BUDGET`: 4 |
| Sequential Qwen | 1,938 | 1,938 | 4,234,884 | 42,003 | 1,823 | 203.83 | `MODEL_BUDGET`: 3 |

| Workflow vs. | Both exact | Workflow only | Baseline only | Neither | Fully metered pairs | Median paired latency delta (s) |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 996 | 4 | 0 | 0 | 996 | -9.83 |
| Sequential Qwen | 997 | 3 | 0 | 0 | 997 | -9.49 |

| Baseline | Paired cases | Token type | Workflow | Baseline tokens | Tokens saved | Savings |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 996 | input | 3,270,071 | 4,203,417 | 933,346 | 22.2% |
| MCP STDIO | 996 | output | 37,681 | 41,698 | 4,017 | 9.63% |
| MCP STDIO | 996 | total | 3,307,752 | 4,245,115 | 937,363 | 22.08% |
| Sequential Qwen | 997 | input | 3,272,335 | 4,178,339 | 906,004 | 21.68% |
| Sequential Qwen | 997 | output | 37,709 | 41,606 | 3,897 | 9.37% |
| Sequential Qwen | 997 | total | 3,310,044 | 4,219,945 | 909,901 | 21.56% |

| Case family | Code Workflow | MCP STDIO | Sequential Qwen |
| --- | --- | --- | --- |
| `calculation-change` | 325 / 325 | 321 / 325 | 322 / 325 |
| `calculation-density` | 675 / 675 | 675 / 675 | 675 / 675 |

### OS package inspection

Manifest SHA-256: `35fd7c546b082ac3b20ff7ad9ba3396572ff4d62fbb94ff3e11485ffdece4937`.

| Mode | Qwen calls | Metered calls | Input tokens | Output tokens | Tool calls | Tool payload (KiB) | Errors |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Code Workflow | 1,000 | 1,000 | 2,300,966 | 25,618 | 1,000 | 179.88 | None |
| MCP STDIO | 1,000 | 1,000 | 2,202,966 | 23,000 | 1,000 | 287.53 | None |
| Sequential Qwen | 1,000 | 1,000 | 2,202,966 | 23,000 | 1,000 | 287.53 | None |

| Workflow vs. | Both exact | Workflow only | Baseline only | Neither | Fully metered pairs | Median paired latency delta (s) |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 1000 | 0 | 0 | 0 | 1000 | -0.41 |
| Sequential Qwen | 1000 | 0 | 0 | 0 | 1000 | -0.39 |

| Baseline | Paired cases | Token type | Workflow | Baseline tokens | Tokens saved | Savings |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 1,000 | input | 2,300,966 | 2,202,966 | -98,000 | -4.45% |
| MCP STDIO | 1,000 | output | 25,618 | 23,000 | -2,618 | -11.38% |
| MCP STDIO | 1,000 | total | 2,326,584 | 2,225,966 | -100,618 | -4.52% |
| Sequential Qwen | 1,000 | input | 2,300,966 | 2,202,966 | -98,000 | -4.45% |
| Sequential Qwen | 1,000 | output | 25,618 | 23,000 | -2,618 | -11.38% |
| Sequential Qwen | 1,000 | total | 2,326,584 | 2,225,966 | -100,618 | -4.52% |

| Case family | Code Workflow | MCP STDIO | Sequential Qwen |
| --- | --- | --- | --- |
| `os-package` | 666 / 666 | 666 / 666 | 666 / 666 |
| `os-package-focused` | 334 / 334 | 334 / 334 | 334 / 334 |

### Defensive remediation

Manifest SHA-256: `dece41abb5d077bac3b2ad1b9ea593f6000053d568bfd338192d61fd72ddc514`.

| Mode | Qwen calls | Metered calls | Input tokens | Output tokens | Tool calls | Tool payload (KiB) | Errors |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Code Workflow | 1,000 | 1,000 | 2,281,652 | 27,645 | 1,000 | 85.37 | None |
| MCP STDIO | 1,000 | 1,000 | 2,173,652 | 28,534 | 1,000 | 138.47 | None |
| Sequential Qwen | 1,000 | 1,000 | 2,173,652 | 28,486 | 1,000 | 138.47 | None |

| Workflow vs. | Both exact | Workflow only | Baseline only | Neither | Fully metered pairs | Median paired latency delta (s) |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 1000 | 0 | 0 | 0 | 1000 | -3.31 |
| Sequential Qwen | 1000 | 0 | 0 | 0 | 1000 | -3.27 |

| Baseline | Paired cases | Token type | Workflow | Baseline tokens | Tokens saved | Savings |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 1,000 | input | 2,281,652 | 2,173,652 | -108,000 | -4.97% |
| MCP STDIO | 1,000 | output | 27,645 | 28,534 | 889 | 3.12% |
| MCP STDIO | 1,000 | total | 2,309,297 | 2,202,186 | -107,111 | -4.86% |
| Sequential Qwen | 1,000 | input | 2,281,652 | 2,173,652 | -108,000 | -4.97% |
| Sequential Qwen | 1,000 | output | 27,645 | 28,486 | 841 | 2.95% |
| Sequential Qwen | 1,000 | total | 2,309,297 | 2,202,138 | -107,159 | -4.87% |

| Case family | Code Workflow | MCP STDIO | Sequential Qwen |
| --- | --- | --- | --- |
| `security-remediation` | 666 / 666 | 666 / 666 | 666 / 666 |
| `security-remediation-focused` | 334 / 334 | 334 / 334 | 334 / 334 |

### Read-only code audit

Manifest SHA-256: `5742e4b82ac8faaff874be8bc1bef2d408505affc99a318546adde589c6a0bce`.

| Mode | Qwen calls | Metered calls | Input tokens | Output tokens | Tool calls | Tool payload (KiB) | Errors |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Code Workflow | 1,000 | 1,000 | 2,281,976 | 21,580 | 1,000 | 177.74 | None |
| MCP STDIO | 1,287 | 1,284 | 2,781,010 | 33,527 | 1,145 | 930.62 | `CASE_TIMEOUT`: 3 |
| Sequential Qwen | 1,283 | 1,277 | 2,765,601 | 33,875 | 1,137 | 899.51 | `CASE_TIMEOUT`: 6 |

| Workflow vs. | Both exact | Workflow only | Baseline only | Neither | Fully metered pairs | Median paired latency delta (s) |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 997 | 3 | 0 | 0 | 997 | -8.38 |
| Sequential Qwen | 994 | 6 | 0 | 0 | 994 | -8.16 |

| Baseline | Paired cases | Token type | Workflow | Baseline tokens | Tokens saved | Savings |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 997 | input | 2,275,117 | 2,781,010 | 505,893 | 18.19% |
| MCP STDIO | 997 | output | 21,529 | 33,527 | 11,998 | 35.79% |
| MCP STDIO | 997 | total | 2,296,646 | 2,814,537 | 517,891 | 18.4% |
| Sequential Qwen | 994 | input | 2,268,254 | 2,761,350 | 493,096 | 17.86% |
| Sequential Qwen | 994 | output | 21,478 | 33,497 | 12,019 | 35.88% |
| Sequential Qwen | 994 | total | 2,289,732 | 2,794,847 | 505,115 | 18.07% |

| Case family | Code Workflow | MCP STDIO | Sequential Qwen |
| --- | --- | --- | --- |
| `artifact-integrity` | 300 / 300 | 300 / 300 | 300 / 300 |
| `documentation` | 68 / 68 | 65 / 68 | 63 / 68 |
| `maintenance` | 17 / 17 | 17 / 17 | 16 / 17 |
| `source-navigation` | 290 / 290 | 290 / 290 | 290 / 290 |
| `text-accounting` | 325 / 325 | 325 / 325 | 325 / 325 |

## Interpretation and limits

- Treat quality, latency, tokens and GPU energy together. A fast failed case is not a successful optimization, and an exact-only token comparison does not replace the all-case accuracy table.
- The cohorts measure constrained tasks over public records. They do not establish live web research, patch-writing success, long-horizon autonomous collaboration, arbitrary OS administration, or general cybersecurity performance.
- Secondary records may recur in agent and security cases. Results are descriptive for these cohorts; no independence across all cases or statistical significance is claimed.
- The coding cohort is reused from v5 and is not independent out-of-distribution evidence. GPU block attribution is valid only if competing workloads were absent.
- The public case ledger excludes raw source records, prompts, completions, free-form errors, local filesystem paths and GPU identifiers.
