# Code Workflow: seven-domain evaluation

See the completed [v13 live comparison](../reports/code-workflow-v13.md), the [compact-catalog ablation](../reports/code-workflow-v13-catalog-ablation.md), and the [v13 test protocol](code-workflow-v13-test-protocol.md). The [v12 full-catalog run](../reports/code-workflow-v12.md) is a separate baseline, not pooled into v13.

The domain corpus was frozen for v6 and reused in v12 and v13. It has
**1,000 distinct cases per domain**. Code Workflow, MCP STDIO and sequential
Qwen run the same 7,000 cases, yielding 21,000 measured case executions per
full campaign. Instructions are derived from real public records, not sampled
production conversations. See the [test protocol](code-workflow-test-protocol.md)
for admission, scoring, performance metrics and publication checks.
See the [v10 retest and operating-point guide](code-workflow-equilibrium.md)
for the common-version repeat and the separate concurrency screen.

| Domain | Source and measured skills | Not measured |
|---|---|---|
| Agent | [Debian package relationships](https://www.debian.org/doc/debian-policy/ch-relationships.html): ready tasks, dependency layers, continuation from completed work and a review threshold | Package installation, full APT resolution, long-horizon collaboration or autonomous delivery |
| Research | [Europe PMC](https://www.ebi.ac.uk/europepmc/webservices/rest/): year and DOI screening of five actual, non-repeated records per case, stable ranking and a shortlist limit | Live search, reading full papers, literature synthesis or scientific judgment |
| Analysis | [USGS ComCat](https://earthquake.usgs.gov/fdsnws/event/1/): disjoint historical event groups, medians, distributions and threshold counts | Forecasting, scientific interpretation or public-safety advice |
| Calculation | [World Development Indicators](https://datahelpdesk.worldbank.org/knowledgebase/articles/889392): historical density and year-on-year population change, exact decimal rounding | General symbolic mathematics and financial advice |
| OS | [Debian binary package metadata](https://www.debian.org/doc/debian-policy/ch-controlfields.html): version, architecture, disk footprint and declared dependencies | Privileged operations, Windows administration and system changes |
| Defensive security | [CISA KEV](https://github.com/cisagov/kev-data): recorded historical patch deadlines, sorting, and the published campaign-use flag | Scanning, exploit development, reproduction, changes to a system or suitability for any particular environment |
| Coding | Files from four pinned public Git repositories: navigation, integrity, counts, documentation and maintenance markers | Patch generation, passing CI or closing a real issue |

Each external case has a distinct primary record, a SHA-256 for its workspace
artifact, and an identifier for the pinned source data. Agent dependency
nodes and secondary patch records may recur across cases; they do not count as
independent cases. Coding is the only cohort reused from v5, so its v6 score
is not independent out-of-distribution evidence. Agent cases include 250
readiness projections, 500 dependency plans, and 250 plans with a review gate.
Other cohorts vary the policy or requested fields; reference step count
describes the scored pipeline, not general task difficulty.

## Workflow library

The same read-only operations are available to all three modes:
`planning.frontier`, `research.shortlist`, `analysis.distribution`,
`math.scaled_ratio`, `os.debian_metadata` and `security.remediation_queue`.
Recipes compose workspace reading, optional JSON decoding and a projection.
`agent.prepare_and_gate` additionally computes a Boolean review condition
that a host can reuse for a branch, assertion or schedule.

~~~powershell
'{"action":"recipe","name":"agent.prepare_and_gate","input":{"path":"handoff.json"}}' | node services/code-workflow/cli.mjs --workspace D:/work
~~~

The input JSON contains `tasks` (`id`, `dependsOn`), a `completed` ID
list and a numeric `reviewAbove` threshold. The result gives the ready
tasks, remaining layers, remaining count and `needsReview`. The recipe
does not execute those tasks or contact a remote service.

## Build, run and monitor

~~~powershell
python services/code-workflow/real-benchmark/build-domains.py --output D:/workflow-data --coding-root D:/coding-corpus
pwsh -File services/code-workflow/real-benchmark/launch-domain-suite.ps1 -CorpusRoot D:/workflow-data -OutputRoot D:/workflow-results -Lanes 8 -CatalogStyle compact
node services/code-workflow/real-benchmark/summarize-domains.mjs --directory D:/workflow-results
~~~

The coding input contains the `manifest.jsonl` and `workspace` produced
by [the Git corpus builder](../services/code-workflow/real-benchmark/README.md).
Use the Python `--raw-from` option to rebuild from a previously captured
`raw` directory rather than requesting a changed upstream snapshot.
`-PreflightOnly` verifies the deterministic reference through all three
execution paths without running Qwen.

Keep other GPU workloads off the machine during measurement. To pause the
active domain, create `pause.requested` in its measured output directory.
A marker at the results root pauses between domains. Wait for the launcher
to exit, remove the marker and rerun with the same options. Do not combine
receipts from different manifests, configurations or overlapping runs.

A domain report requires 3,000 outcomes. The final publication requires all
seven reports and their matching preflight and energy measurements. It
contains aggregate and sanitized per-case results; raw source records,
private paths and local inference transcripts are not published.
