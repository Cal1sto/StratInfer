# Code Workflow reliability audit: v10 findings and v11/v12 retests

This is a live Qwen retest, not a rescore. The v10 campaign was paused after
its in-flight coding cases completed. Its original manifests, results and
matching source fingerprint remain available for reproduction.

## Root causes reproduced on the local model

| Area | Evidence from v10 | Change under test |
|---|---|---|
| Debian package inspection | Both sequential modes scored 0/1,000. The model repeatedly called the nonexistent `os.debian_metadata_file` or passed a `path` to the text-only `os.debian_metadata`. | Register the actual bounded UTF-8 file operation in all three modes. It uses the same validated parser. Unknown names still fail; there is no fuzzy substitution. |
| Calculation | Workflow rejected 261 plans because the selected recipe only accepted `path`. Trace: Qwen sent `places`, but also guessed the file's scale, including 1 instead of the stored 100 and 1000 instead of the stored 1. | Declare permitted controls, distinguish precision from operands, protect stored scale, and allow one metered read-only correction if there is an attempt left. |
| Analysis | Thirty Workflow plans failed the same path-only argument check. | Use the registered snapshot schema for the recipe's optional controls. |
| Agent review gates | MCP and sequential direct often exhausted their turn budget even though preflight succeeded. | Expose the bounded frontier and review flag as one composable operation, alongside the primitives. |

The engine does not look up the expected answer or force a recipe. Qwen still
selects each action. An explicit allowed policy may change precision or a
threshold without changing the source record. A contradictory claimed scale
is rejected, never dropped or coerced. An application can compose an explicit
calculation with different operands through the separate arithmetic primitive.
Wrong, unsupported, invalid and timed-out answers remain failures on solvable
cases. A valid output format is not proof of correct intent or reasoning.

## First live results and the remaining defect

These are observed outcomes at eight concurrent requests, not extrapolated
accuracy. On the same eight known OS cases, the old Workflow/MCP/sequential
scores were 6/8, 0/8 and 0/8; v11 obtained 5/8, 8/8 and 8/8. This fixed the
transport-independent missing-operation problem, but was a local Workflow
regression. On eight known calculation cases, the scores moved from 1/8, 6/8
and 6/8 to 8/8 in all three modes. Five Workflow attempts used the bounded
second planning turn. All three modes scored 6/6 on the six new OS tasks.

The v11 Workflow diagnostic reproduced these specific proposals:
`architecture -> {@: architecture}` and `installedKiB -> {@: installedKiB}`.
They named the exact declared fields of the explicitly selected recipe, but
the numeric recipe result identifier was missing. V12 supplies it only for
same-name fields that the declared recipe actually returns. Unknown fields,
aliases and ambiguous references still fail. The output value itself is
always computed by a tool. V11 receipts were retained separately and the
remaining domains were scheduled on v12 to avoid mixing protocols.

## Retest design

The live pilot includes 38 original cases from seven domains, intentionally
weighted toward cases that previously failed, and six new package comparisons
using twelve real Debian package IDs absent from the source `agent` and `os`
manifests. Each new comparison requires reading one JSON artifact, parsing
two actual package paragraphs and computing the installed-size difference.
It has no prepackaged recipe. Independent expected outputs are not provided
to the model. The same cases are run in Workflow, MCP STDIO and sequential
direct on isolated GPU blocks (132 live attempts). A model-free preflight is
required but does not count as a model pass.

For safety, a full OS repeat is admitted only after all three modes pass both
the targeted OS set and the unseen OS set. Calculation has an independent
gate. Receipts from versions and workloads are never combined. Pilot ratios
are neither population accuracy estimates nor a guarantee on arbitrary tasks.

```powershell
python services/code-workflow/real-benchmark/build-v11-pilot.py --corpus D:/frozen-corpus --previous D:/v10-measured --output D:/reliability-pilot
pwsh -File services/code-workflow/real-benchmark/launch-reliability-pilot.ps1 -CorpusRoot D:/frozen-corpus -PilotRoot D:/reliability-pilot -Lanes 8 -RepeatEligible
```
