# Code Workflow v10: seven-domain retest and operating trade-offs

The campaign uses the same seven frozen cohorts described in the
[domain guide](code-workflow-domains.md). Every domain receives a fresh v10
reference preflight through all three tool paths. The complete comparison
needs 21,000 measured Qwen outcomes at eight concurrent clients: 1,000 per
domain per mode. The full v10 research receipts can be reused only when the
model, manifest, suite fingerprint, load settings and GPU board identities
match the six new batches. No v5 or v6 inference outcomes enter the v10 score.

## Identify what changed

- Compare the three modes on the same IDs and output contracts, including
  failed attempts. Split accuracy by underlying case family, not just role.
- When old receipts exist for the same manifest, separately count exact in
  both versions, repaired, regressed and failed in both. If the older run
  was partial, name its actual matched denominator. Do not identify a
  different workload as a regression or extrapolate from a partial block.
- Record p50/p95, throughput, metering coverage, input and output tokens,
  NVML board energy, and joules per exact result. Input and output savings
  on successful results use the same fully metered, exact paired cases.

## Find an operating point

After the full campaign, the load screen uses 24 cases per domain. It ranks
IDs by SHA-256, alternates among case families, and freezes the selection
before inference. This deliberately covers small case families and is not a
frequency-weighted estimate. The same cases are run against Workflow, MCP
STDIO and sequential Qwen at **2, 4 and 8 concurrent clients**, isolated one
mode at a time: **1,512 additional measured executions**.

A setting is eligible only if its mode got all 1,000 full-run cases right at
eight clients, and every case in its own load sample is exact and fully
metered. If none is eligible, the report shows no recommendation. Among
eligible settings, a setting is non-dominated if there is no other setting
that matches or improves it on all five objectives and improves at least
one. The objectives are p95 latency, input tokens per case, output tokens per
case, GPU joules per exact result, and batch seconds per exact result. The
balanced setting minimizes its worst relative penalty across those five
metrics compared with their best observed values. This makes the preference
explicit; an energy, token or response-tail budget can justify a different
choice on the frontier. Ties prefer lower concurrency.

These are short, isolated load screens. A low-client recommendation is not
a complete 1,000-case qualification at that load, and a 24-case p95 does not
prove production tail latency. Board-energy counters cannot attribute
energy to a case family or measure system wall power. Confirm close results
with longer, repeated samples before changing a production setting.

## Run from the repository root

```powershell
pwsh -File services/code-workflow/real-benchmark/launch-domain-suite.ps1 -CorpusRoot D:/corpus -OutputRoot D:/measured -Lanes 8
pwsh -File services/code-workflow/real-benchmark/launch-equilibrium.ps1 -CorpusRoot D:/corpus -MeasuredRoot D:/measured -OutputRoot D:/calibration -HistoricalRoot D:/v6-measured -CodingBaseline D:/v5-coding
```

The full report is `measured/domain-comparison.md`. The load and transition
report is `calibration/equilibrium.md`, with detailed family metrics in the
adjacent JSON. `-WaitForFull` lets the load worker prepare its sample without
inference and start measuring only after the full-run lock is released.
