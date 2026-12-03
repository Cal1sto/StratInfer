# Code Workflow v12: seven-domain benchmark

21,000 measured executions across 7,000 frozen cases. Each case ran through the same three modes.

[Test protocol](../docs/code-workflow-test-protocol.md) · [Datasets and scope](../docs/code-workflow-domains.md) · [Summary data](data/code-workflow-v12-summary.json) · [Case metrics (gzip)](data/code-workflow-v12-cases.jsonl.gz)

## Overall results

| Mode | Exact / attempted | Accuracy | P50 (s) | P95 (s) | Batch time (h) | GPU energy (Wh) | J / exact |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Code Workflow | 7,000 / 7,000 | 100% | 14.16 | 27.61 | 3.43 | 551.07 | 283.41 |
| MCP STDIO | 6,986 / 7,000 | 99.8% | 14.73 | 38.8 | 4.64 | 790.24 | 407.22 |
| Sequential Qwen | 6,995 / 7,000 | 99.93% | 13.43 | 39.23 | 4.58 | 780.67 | 401.77 |

Overall figures weight the seven equal-size cohorts equally. Overall latency percentiles are calculated from individual cases, not averages of per-domain percentiles.

## Token usage across all domains

| Mode | Metered / total Qwen calls | Reported input tokens | Reported output tokens |
| --- | --- | --- | --- |
| Code Workflow | 8,038 / 8,038 | 21,964,303 | 207,194 |
| MCP STDIO | 8,238 / 8,246 | 17,973,785 | 198,648 |
| Sequential Qwen | 8,194 / 8,199 | 17,866,979 | 197,984 |

The totals above include available usage from both successful and failed attempts. The paired comparison below uses only identical case IDs answered exactly with all calls metered in both modes. Cohorts can differ by baseline; global savings divide summed token deltas by summed baseline tokens, not by an average of domain percentages.

| Baseline | Paired cases | Token type | Workflow | Baseline tokens | Tokens saved | Savings |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 6,986 | input | 21,926,219 | 17,841,184 | -4,085,035 | -22.9% |
| MCP STDIO | 6,986 | output | 206,902 | 197,107 | -9,795 | -4.97% |
| MCP STDIO | 6,986 | total | 22,133,121 | 18,038,291 | -4,094,830 | -22.7% |
| Sequential Qwen | 6,995 | input | 21,950,651 | 17,853,966 | -4,096,685 | -22.95% |
| Sequential Qwen | 6,995 | output | 207,109 | 197,427 | -9,682 | -4.9% |
| Sequential Qwen | 6,995 | total | 22,157,760 | 18,051,393 | -4,106,367 | -22.75% |

## Measurement conditions

- Model: `qwen3.8-flash-next-iq3_s`; execution protocol: `artifact-paired-v12`.
- 8 clients per mode; modes ran in separate GPU measurement blocks. Workflow plan cache disabled.
- Engine requests use temperature zero. Sequential modes have at most 8 turns, 1,600 completion tokens and 240 seconds per case. Workflow allows one repair of an invalid plan; this compares execution designs, not equal model-call counts.
- Source, prompt and suite fingerprints are listed in the summary JSON. Every cohort passed exact three-path preflight qualification before inference.
- GPU energy is the sum of board counters, including failed cases; CPU, RAM, storage and wall power are unmeasured. The idle estimate is reported separately in the JSON.
- Input and output tokens are the API prompt and completion counters. Missing usage is never imputed. These are not measurements of uncached GPU prefill work or pricing. Latency includes local queueing.

## Per-domain results

| Domain | Mode | Exact | P50 (s) | P95 (s) | Cases / hour | GPU energy (Wh) | J / exact |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Agent planning | Code Workflow | 1000 / 1000 | 11.33 | 17.54 | 2,465.7 | 67.86 | 244.3 |
| Agent planning | MCP STDIO | 1000 / 1000 | 5.56 | 10.3 | 4,451.8 | 36.41 | 131.07 |
| Agent planning | Sequential Qwen | 1000 / 1000 | 5.58 | 10.25 | 4,378.4 | 37.17 | 133.8 |
| Bibliographic screening | Code Workflow | 1000 / 1000 | 14.65 | 16.99 | 1,913.6 | 82.84 | 298.21 |
| Bibliographic screening | MCP STDIO | 1000 / 1000 | 24.38 | 27.02 | 1,181 | 146.7 | 528.11 |
| Bibliographic screening | Sequential Qwen | 1000 / 1000 | 24.38 | 24.58 | 1,187.4 | 146.18 | 526.26 |
| Data analysis | Code Workflow | 1000 / 1000 | 19.29 | 25.5 | 1,561.1 | 106.29 | 382.65 |
| Data analysis | MCP STDIO | 1000 / 1000 | 12.35 | 15.92 | 2,294.5 | 74.34 | 267.62 |
| Data analysis | Sequential Qwen | 1000 / 1000 | 11.18 | 15.92 | 2,497.8 | 67.85 | 244.27 |
| Fixed-point calculation | Code Workflow | 1000 / 1000 | 26.35 | 29.08 | 1,327.2 | 118.14 | 425.32 |
| Fixed-point calculation | MCP STDIO | 994 / 1000 | 36.47 | 57.01 | 789.7 | 214.81 | 777.98 |
| Fixed-point calculation | Sequential Qwen | 1000 / 1000 | 36.49 | 53.38 | 800.3 | 212.66 | 765.58 |
| OS package inspection | Code Workflow | 1000 / 1000 | 7.45 | 19.22 | 3,190.3 | 52.37 | 188.54 |
| OS package inspection | MCP STDIO | 1000 / 1000 | 12.3 | 12.48 | 2,604 | 65.23 | 234.82 |
| OS package inspection | Sequential Qwen | 1000 / 1000 | 10.08 | 12.45 | 2,661.4 | 63.75 | 229.5 |
| Defensive remediation | Code Workflow | 1000 / 1000 | 6.43 | 15.58 | 3,249.7 | 48.42 | 174.3 |
| Defensive remediation | MCP STDIO | 1000 / 1000 | 10.14 | 17.81 | 2,390.2 | 70.51 | 253.83 |
| Defensive remediation | Sequential Qwen | 1000 / 1000 | 10.14 | 17.81 | 2,389.6 | 70.57 | 254.06 |
| Read-only code audit | Code Workflow | 1000 / 1000 | 14.23 | 17.1 | 2,043.2 | 75.15 | 270.54 |
| Read-only code audit | MCP STDIO | 992 / 1000 | 22.97 | 104.53 | 939 | 182.25 | 661.4 |
| Read-only code audit | Sequential Qwen | 995 / 1000 | 23.19 | 108.38 | 938.7 | 182.48 | 660.22 |

### Agent planning

Manifest SHA-256: `54964db914a60d138b27333115606b1fe002063545c900720d3eedd504b802a9`.

| Mode | Qwen calls | Metered calls | Input tokens | Output tokens | Tool calls | Tool payload (KiB) | Errors |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Code Workflow | 1,000 | 1,000 | 2,741,750 | 19,250 | 1,000 | 315.52 | None |
| MCP STDIO | 1,000 | 1,000 | 2,205,750 | 24,250 | 1,000 | 425.36 | None |
| Sequential Qwen | 1,000 | 1,000 | 2,205,750 | 24,250 | 1,000 | 425.36 | None |

| Workflow vs. | Both exact | Workflow only | Baseline only | Neither | Fully metered pairs | Median paired latency delta (s) |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 1000 | 0 | 0 | 0 | 1000 | 5.09 |
| Sequential Qwen | 1000 | 0 | 0 | 0 | 1000 | 4.89 |

| Baseline | Paired cases | Token type | Workflow | Baseline tokens | Tokens saved | Savings |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 1,000 | input | 2,741,750 | 2,205,750 | -536,000 | -24.3% |
| MCP STDIO | 1,000 | output | 19,250 | 24,250 | 5,000 | 20.62% |
| MCP STDIO | 1,000 | total | 2,761,000 | 2,230,000 | -531,000 | -23.81% |
| Sequential Qwen | 1,000 | input | 2,741,750 | 2,205,750 | -536,000 | -24.3% |
| Sequential Qwen | 1,000 | output | 19,250 | 24,250 | 5,000 | 20.62% |
| Sequential Qwen | 1,000 | total | 2,761,000 | 2,230,000 | -531,000 | -23.81% |

| Case family | Code Workflow | MCP STDIO | Sequential Qwen |
| --- | --- | --- | --- |
| `agent-gated` | 250 / 250 | 250 / 250 | 250 / 250 |
| `agent-preparation` | 500 / 500 | 500 / 500 | 500 / 500 |
| `agent-preparation-focused` | 250 / 250 | 250 / 250 | 250 / 250 |

### Bibliographic screening

Manifest SHA-256: `8f682ad5df5424ea0ca42d8c4850f08e97957672db9fed2675673b348c807cc5`.

| Mode | Qwen calls | Metered calls | Input tokens | Output tokens | Tool calls | Tool payload (KiB) | Errors |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Code Workflow | 1,000 | 1,000 | 2,714,994 | 36,320 | 1,000 | 66.99 | None |
| MCP STDIO | 1,000 | 1,000 | 2,153,994 | 23,000 | 1,000 | 108.34 | None |
| Sequential Qwen | 1,000 | 1,000 | 2,153,994 | 23,000 | 1,000 | 108.34 | None |

| Workflow vs. | Both exact | Workflow only | Baseline only | Neither | Fully metered pairs | Median paired latency delta (s) |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 1000 | 0 | 0 | 0 | 1000 | -9.72 |
| Sequential Qwen | 1000 | 0 | 0 | 0 | 1000 | -9.71 |

| Baseline | Paired cases | Token type | Workflow | Baseline tokens | Tokens saved | Savings |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 1,000 | input | 2,714,994 | 2,153,994 | -561,000 | -26.04% |
| MCP STDIO | 1,000 | output | 36,320 | 23,000 | -13,320 | -57.91% |
| MCP STDIO | 1,000 | total | 2,751,314 | 2,176,994 | -574,320 | -26.38% |
| Sequential Qwen | 1,000 | input | 2,714,994 | 2,153,994 | -561,000 | -26.04% |
| Sequential Qwen | 1,000 | output | 36,320 | 23,000 | -13,320 | -57.91% |
| Sequential Qwen | 1,000 | total | 2,751,314 | 2,176,994 | -574,320 | -26.38% |

| Case family | Code Workflow | MCP STDIO | Sequential Qwen |
| --- | --- | --- | --- |
| `research-screening` | 666 / 666 | 666 / 666 | 666 / 666 |
| `research-screening-focused` | 334 / 334 | 334 / 334 | 334 / 334 |

### Data analysis

Manifest SHA-256: `7b0c9f80b459550bab5c250971a094fe9804c508d6026e50e7ccbe6da6448274`.

| Mode | Qwen calls | Metered calls | Input tokens | Output tokens | Tool calls | Tool payload (KiB) | Errors |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Code Workflow | 1,476 | 1,476 | 4,060,966 | 37,503 | 1,000 | 63.13 | None |
| MCP STDIO | 1,000 | 1,000 | 2,182,974 | 24,565 | 1,000 | 120.13 | None |
| Sequential Qwen | 1,000 | 1,000 | 2,182,974 | 24,550 | 1,000 | 120.09 | None |

| Workflow vs. | Both exact | Workflow only | Baseline only | Neither | Fully metered pairs | Median paired latency delta (s) |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 1000 | 0 | 0 | 0 | 1000 | 5.98 |
| Sequential Qwen | 1000 | 0 | 0 | 0 | 1000 | 7.43 |

| Baseline | Paired cases | Token type | Workflow | Baseline tokens | Tokens saved | Savings |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 1,000 | input | 4,060,966 | 2,182,974 | -1,877,992 | -86.03% |
| MCP STDIO | 1,000 | output | 37,503 | 24,565 | -12,938 | -52.67% |
| MCP STDIO | 1,000 | total | 4,098,469 | 2,207,539 | -1,890,930 | -85.66% |
| Sequential Qwen | 1,000 | input | 4,060,966 | 2,182,974 | -1,877,992 | -86.03% |
| Sequential Qwen | 1,000 | output | 37,503 | 24,550 | -12,953 | -52.76% |
| Sequential Qwen | 1,000 | total | 4,098,469 | 2,207,524 | -1,890,945 | -85.66% |

| Case family | Code Workflow | MCP STDIO | Sequential Qwen |
| --- | --- | --- | --- |
| `analysis-distribution` | 666 / 666 | 666 / 666 | 666 / 666 |
| `analysis-distribution-focused` | 334 / 334 | 334 / 334 | 334 / 334 |

### Fixed-point calculation

Manifest SHA-256: `f959062c019f7563345a6b4c833bfb96d743bda780810d152c605ed8d0ea22d1`.

| Mode | Qwen calls | Metered calls | Input tokens | Output tokens | Tool calls | Tool payload (KiB) | Errors |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Code Workflow | 1,562 | 1,562 | 4,252,999 | 39,963 | 1,562 | 36.92 | None |
| MCP STDIO | 1,968 | 1,968 | 4,304,177 | 42,273 | 1,821 | 202.9 | `MODEL_BUDGET`: 6 |
| Sequential Qwen | 1,911 | 1,911 | 4,168,668 | 41,561 | 1,813 | 201.72 | None |

| Workflow vs. | Both exact | Workflow only | Baseline only | Neither | Fully metered pairs | Median paired latency delta (s) |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 994 | 6 | 0 | 0 | 994 | -11.61 |
| Sequential Qwen | 1000 | 0 | 0 | 0 | 1000 | -11.9 |

| Baseline | Paired cases | Token type | Workflow | Baseline tokens | Tokens saved | Savings |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 994 | input | 4,236,758 | 4,191,046 | -45,712 | -1.09% |
| MCP STDIO | 994 | output | 39,807 | 41,551 | 1,744 | 4.2% |
| MCP STDIO | 994 | total | 4,276,565 | 4,232,597 | -43,968 | -1.04% |
| Sequential Qwen | 1,000 | input | 4,252,999 | 4,168,668 | -84,331 | -2.02% |
| Sequential Qwen | 1,000 | output | 39,963 | 41,561 | 1,598 | 3.84% |
| Sequential Qwen | 1,000 | total | 4,292,962 | 4,210,229 | -82,733 | -1.97% |

| Case family | Code Workflow | MCP STDIO | Sequential Qwen |
| --- | --- | --- | --- |
| `calculation-change` | 325 / 325 | 319 / 325 | 325 / 325 |
| `calculation-density` | 675 / 675 | 675 / 675 | 675 / 675 |

### OS package inspection

Manifest SHA-256: `35fd7c546b082ac3b20ff7ad9ba3396572ff4d62fbb94ff3e11485ffdece4937`.

| Mode | Qwen calls | Metered calls | Input tokens | Output tokens | Tool calls | Tool payload (KiB) | Errors |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Code Workflow | 1,000 | 1,000 | 2,743,966 | 24,894 | 1,000 | 179.88 | None |
| MCP STDIO | 1,000 | 1,000 | 2,202,966 | 23,000 | 1,000 | 287.53 | None |
| Sequential Qwen | 1,000 | 1,000 | 2,202,966 | 23,000 | 1,000 | 287.53 | None |

| Workflow vs. | Both exact | Workflow only | Baseline only | Neither | Fully metered pairs | Median paired latency delta (s) |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 1000 | 0 | 0 | 0 | 1000 | -2.8 |
| Sequential Qwen | 1000 | 0 | 0 | 0 | 1000 | -2.76 |

| Baseline | Paired cases | Token type | Workflow | Baseline tokens | Tokens saved | Savings |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 1,000 | input | 2,743,966 | 2,202,966 | -541,000 | -24.56% |
| MCP STDIO | 1,000 | output | 24,894 | 23,000 | -1,894 | -8.23% |
| MCP STDIO | 1,000 | total | 2,768,860 | 2,225,966 | -542,894 | -24.39% |
| Sequential Qwen | 1,000 | input | 2,743,966 | 2,202,966 | -541,000 | -24.56% |
| Sequential Qwen | 1,000 | output | 24,894 | 23,000 | -1,894 | -8.23% |
| Sequential Qwen | 1,000 | total | 2,768,860 | 2,225,966 | -542,894 | -24.39% |

| Case family | Code Workflow | MCP STDIO | Sequential Qwen |
| --- | --- | --- | --- |
| `os-package` | 666 / 666 | 666 / 666 | 666 / 666 |
| `os-package-focused` | 334 / 334 | 334 / 334 | 334 / 334 |

### Defensive remediation

Manifest SHA-256: `dece41abb5d077bac3b2ad1b9ea593f6000053d568bfd338192d61fd72ddc514`.

| Mode | Qwen calls | Metered calls | Input tokens | Output tokens | Tool calls | Tool payload (KiB) | Errors |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Code Workflow | 1,000 | 1,000 | 2,724,652 | 27,684 | 1,000 | 85.37 | None |
| MCP STDIO | 1,000 | 1,000 | 2,173,652 | 28,406 | 1,000 | 138.47 | None |
| Sequential Qwen | 1,000 | 1,000 | 2,173,652 | 28,358 | 1,000 | 138.47 | None |

| Workflow vs. | Both exact | Workflow only | Baseline only | Neither | Fully metered pairs | Median paired latency delta (s) |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 1000 | 0 | 0 | 0 | 1000 | -3.55 |
| Sequential Qwen | 1000 | 0 | 0 | 0 | 1000 | -3.56 |

| Baseline | Paired cases | Token type | Workflow | Baseline tokens | Tokens saved | Savings |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 1,000 | input | 2,724,652 | 2,173,652 | -551,000 | -25.35% |
| MCP STDIO | 1,000 | output | 27,684 | 28,406 | 722 | 2.54% |
| MCP STDIO | 1,000 | total | 2,752,336 | 2,202,058 | -550,278 | -24.99% |
| Sequential Qwen | 1,000 | input | 2,724,652 | 2,173,652 | -551,000 | -25.35% |
| Sequential Qwen | 1,000 | output | 27,684 | 28,358 | 674 | 2.38% |
| Sequential Qwen | 1,000 | total | 2,752,336 | 2,202,010 | -550,326 | -24.99% |

| Case family | Code Workflow | MCP STDIO | Sequential Qwen |
| --- | --- | --- | --- |
| `security-remediation` | 666 / 666 | 666 / 666 | 666 / 666 |
| `security-remediation-focused` | 334 / 334 | 334 / 334 | 334 / 334 |

### Read-only code audit

Manifest SHA-256: `5742e4b82ac8faaff874be8bc1bef2d408505affc99a318546adde589c6a0bce`.

| Mode | Qwen calls | Metered calls | Input tokens | Output tokens | Tool calls | Tool payload (KiB) | Errors |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Code Workflow | 1,000 | 1,000 | 2,724,976 | 21,580 | 1,000 | 177.74 | None |
| MCP STDIO | 1,278 | 1,270 | 2,750,272 | 33,154 | 1,138 | 900.83 | `CASE_TIMEOUT`: 8 |
| Sequential Qwen | 1,288 | 1,283 | 2,778,975 | 33,265 | 1,144 | 926.09 | `CASE_TIMEOUT`: 5 |

| Workflow vs. | Both exact | Workflow only | Baseline only | Neither | Fully metered pairs | Median paired latency delta (s) |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 992 | 8 | 0 | 0 | 992 | -8.65 |
| Sequential Qwen | 995 | 5 | 0 | 0 | 995 | -9.21 |

| Baseline | Paired cases | Token type | Workflow | Baseline tokens | Tokens saved | Savings |
| --- | --- | --- | --- | --- | --- | --- |
| MCP STDIO | 992 | input | 2,703,133 | 2,730,802 | 27,669 | 1.01% |
| MCP STDIO | 992 | output | 21,444 | 32,335 | 10,891 | 33.68% |
| MCP STDIO | 992 | total | 2,724,577 | 2,763,137 | 38,560 | 1.4% |
| Sequential Qwen | 995 | input | 2,711,324 | 2,765,962 | 54,638 | 1.98% |
| Sequential Qwen | 995 | output | 21,495 | 32,708 | 11,213 | 34.28% |
| Sequential Qwen | 995 | total | 2,732,819 | 2,798,670 | 65,851 | 2.35% |

| Case family | Code Workflow | MCP STDIO | Sequential Qwen |
| --- | --- | --- | --- |
| `artifact-integrity` | 300 / 300 | 300 / 300 | 300 / 300 |
| `documentation` | 68 / 68 | 61 / 68 | 64 / 68 |
| `maintenance` | 17 / 17 | 16 / 17 | 16 / 17 |
| `source-navigation` | 290 / 290 | 290 / 290 | 290 / 290 |
| `text-accounting` | 325 / 325 | 325 / 325 | 325 / 325 |

## Interpretation and limits

- Treat quality, latency, tokens and GPU energy together. A fast failed case is not a successful optimization, and an exact-only token comparison does not replace the all-case accuracy table.
- The cohorts measure constrained tasks over public records. They do not establish live web research, patch-writing success, long-horizon autonomous collaboration, arbitrary OS administration, or general cybersecurity performance.
- Secondary records may recur in agent and security cases. Results are descriptive for these cohorts; no independence across all cases or statistical significance is claimed.
- The coding cohort is reused from v5 and is not independent out-of-distribution evidence. GPU block attribution is valid only if competing workloads were absent.
- The public case ledger excludes raw source records, prompts, completions, free-form errors, local filesystem paths and GPU identifiers.
