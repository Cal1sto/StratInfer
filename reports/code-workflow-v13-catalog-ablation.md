# Code Workflow v13: compact catalog ablation

[Full v13 Workflow / MCP / sequential report](code-workflow-v13.md) · [Frozen full-catalog v12 benchmark](code-workflow-v12.md) · [Prompt probe data](data/code-workflow-v13-prompt-meter.json) · [Targeted pilot](code-workflow-v13-catalog-progress.md)

## What changed

The compact catalog retains all tool and recipe IDs, bindings, argument types, optional controls and enums. Repeated snapshot policies are stated once; recipe links reuse the named operation's contract. The compile validators, evidence requirements, application tools and control prompts remain unchanged. No task-specific tool filtering was used.

The one-token API probe covered 21 real case pairs. It observed 57,271 → 47,968 prompt tokens (16.24% saved). This is first-request input metering, not exactness or cached compute.

## Actual task executions

Workflow used the full catalog in v12 and compact in v13. The following comparisons pair the same 7,000 cases and include retries. The input/output table only includes the 7,000 identical exact cases with complete metering.

| Token type | Full Workflow | Compact Workflow | Tokens saved | Savings |
| --- | --- | --- | --- | --- |
| input | 21,964,303 | 17,068,197 | 4,896,106 | 22.29% |
| output | 207,194 | 194,103 | 13,091 | 6.32% |
| total | 22,171,497 | 17,262,300 | 4,909,197 | 22.14% |

| Role | Full exact | Compact exact | Fully metered pairs | Input saved | Output saved | Total saved |
| --- | --- | --- | --- | --- | --- | --- |
| agent | 1000/1,000 | 1000/1,000 | 1,000 | 16.16% | -0.22% | 16.04% |
| research | 1000/1,000 | 1000/1,000 | 1,000 | 16.32% | -0.52% | 16.09% |
| analysis | 1000/1,000 | 1000/1,000 | 1,000 | 42.04% | 31.56% | 41.94% |
| calculation | 1000/1,000 | 1000/1,000 | 1,000 | 22.9% | 5.43% | 22.74% |
| os | 1000/1,000 | 1000/1,000 | 1,000 | 16.14% | -2.91% | 15.97% |
| security | 1000/1,000 | 1000/1,000 | 1,000 | 16.26% | 0.14% | 16.1% |
| coding | 1000/1,000 | 1000/1,000 | 1,000 | 16.26% | 0% | 16.13% |

Full-catalog-only exact outcomes: **0**; compact-catalog-only exact outcomes: **0**. Failures are not converted into token savings.

Workflow used 8,038 model calls with the full catalog and 7,468 with the compact catalog. A shorter first prompt is not the whole saving: the number of repair calls also changed. See the targeted pilot for cases where the opposite happened.

## Operational comparison

| Mode | Exact cases | P50 (s) | P95 (s) | GPU board Wh |
| --- | --- | --- | --- | --- |
| Workflow v12 full | 7,000 | 14.16 | 27.61 | 551.07 |
| Workflow v13 compact | 7,000 | 5.9 | 20.46 | 292.4 |
| MCP STDIO v13 | 6,993 | 9.06 | 28.66 | 574.8 |
| Sequential Qwen v13 | 6,991 | 8.98 | 28.6 | 575.16 |

| v13 paired baseline | Exact metered pairs | Input token savings | Output token savings | Total token savings |
| --- | --- | --- | --- | --- |
| MCP STDIO | 6,993 | 4.76% | 2.34% | 4.73% |
| Sequential Qwen | 6,991 | 4.54% | 2.26% | 4.52% |

Results are not pooled across versions. Cross-version latency and energy are descriptive: v12 and v13 were different measurement sessions. v13 alone provides the same-campaign control comparison. Board readings omit wall power and no per-token decoding acceleration is established.

- Local model: qwen3.8-flash-next-iq3_s.
- Full catalog: 852727e88aec0211e36a70410c3476838525278b8e632c6be06372b0b648e7f1; compact catalog: 1f56609d04067cd03edf688af52041d95bcc18a96ee4999d2bcf82057751c4cf.
- Qualification status: no loss of exact outcomes and fewer metered input tokens in this suite; available as an opt-in, not selected automatically.
