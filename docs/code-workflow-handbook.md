# Code Workflow Handbook

Code Workflow lets an agent delegate bounded, repeatable work to the local StratInfer runtime. The agent specifies the goal and binds inputs; the runtime validates and executes registered operations and returns data selected by the plan. It does not interpret generated JavaScript or shell commands.

- [Complete built-in reference](code-workflow-reference.md): every operation, complete snippets, registered recipes, expanded graphs, outputs and fixtures.
- [Qwen integration guide](code-workflow-qwen-guide.md): choose a capability, bind a request, and produce a compact draft.
- [Qwen training and feedback design](code-workflow-qwen-learning.md): proposed training and deployment gates, not an installed training loop.
- [Machine-readable reference](../services/code-workflow/examples/reference.json): the same requests, fixture schemas and example results for programmatic retrieval.
- [Coverage and MCP limits](code-workflow-coverage.md): what needs a trusted adapter. [Test protocol](code-workflow-test-protocol.md): separate evaluation, not the example results.

## What to Use

| Unit | Meaning | Choose it when… |
|---|---|---|
| Operation | Typed primitive registered as `namespace.name`. | One capability answers the request, such as a file hash. |
| Snippet | Copyable request or step binding an operation or recipe. | You need an invocation example, not a new runtime feature. |
| Named recipe | Registered, parameterized plan with a stable ID. | The existing behavior, policy and result match the user request. |
| Custom workflow | A versioned, ordered array of steps with dependency references. | A recipe does not match; the task is still expressible with registered primitives. |
| Schedule | Host configuration that runs a plan or recipe in UTC slots. | Work must run at a future time or recur. A step delay is not a schedule. |
| Extension | A host-registered operation, possibly backed by an allowlisted MCP provider. | The action is outside the native inventory and has been explicitly approved. |

The reference inventories **all registered built-ins**, not every installed tool or possible task. The [existing named recipes](code-workflow-reference.md#named-recipes) can be called without a planner. The [seven complete role examples](code-workflow-reference.md#complete-workflow-examples) are runnable requests, not registry aliases. Historical benchmark plans are not published as new named recipes.

## Run and Discover

Use Node.js 24 and run these commands from the repository root. In PowerShell, use PowerShell 7 or otherwise configure UTF-8 input to the CLI.

```powershell
'{"action":"catalog","domain":"files","detail":true}' | node services/code-workflow/cli.mjs
'{"action":"recipes"}' | node services/code-workflow/cli.mjs
node services/code-workflow/examples/reference.mjs --kind workflow --summary
node services/code-workflow/examples/reference.mjs --kind recipe --id docs.review --run
```

`--run` runs an example in a fresh temporary fixture workspace, never on project files. Use the regular CLI for a named real workspace. For example, extract a recipe snippet and run it against a project that has its own `README.md`:

```powershell
$record = node services/code-workflow/examples/reference.mjs --kind recipe --id docs.review | ConvertFrom-Json
$record.entries[0].request | ConvertTo-Json -Depth 40 -Compress | node services/code-workflow/cli.mjs --workspace .
```

Replace example paths, thresholds and other input values deliberately. An example’s sample digest is valid only for its fixture. Preview `expanded` in a recipe record to review the exact graph and merged input. Named `recipe` calls apply recipe defaults; copying only the expanded plan without its input may leave unresolved references.

### Direct CLI Actions

| `action` | Other fields | Result |
|---|---|---|
| `catalog` | Optional `domain`, Boolean `detail`. | Live operation inventory; `detail` includes typed argument rules. Filter large catalogs by namespace. |
| `recipes` | None. | Named recipe IDs, descriptions, required inputs, defaults and optional inputs. |
| `validate` | `plan`. | Validates structure, installed operations, argument names, static values and reference order; does not open files or execute. |
| `run` | `plan`, optional `input` and Boolean `trace`. | Executes the validated graph, resolving and checking dynamic arguments. |
| `recipe` | `name`, `input` if required, optional Boolean `trace`. | Resolves, binds and executes a registered recipe. |

Success is `{"ok":true,"result":...}`. On failure, the CLI returns `{"ok":false,"error":{"code":...,"message":...}}` and exits nonzero. A failing step is attached when available. `trace: true` adds executed step IDs and JSON byte sizes, or `skipped: true`, but no intermediate values. The SDK offers `catalog`, `recipes`, `recipePlan`, `validate`, `run`, `runRecipe` and `dispatch`; runtime failures throw/reject with an error.

## Build a Workflow

1. **Write the output contract.** Name the fields, units and rounding policy before choosing operations. Distinguish array versus object, integer versus numeric, and fixed-decimal string versus numeric.
2. **Locate the available source.** Keep data in `input`, or pass workspace-relative filenames to existing operations. Do not copy entire file contents into the model prompt. If comparing two policies on a mutable record, read once, then bind both branches to that same snapshot.
3. **Choose the smallest correct route.** Prefer a named recipe when exact; otherwise one operation or a composition. Use `files.read_json` for a JSON file instead of sending its raw text through the model. For specialized snapshots, prefer their typed file readers when their policy matches.
4. **Give each step a stable ID.** Plan version is `1`. Step IDs are lowercase, start with a letter, contain at most 48 ASCII letters/digits/underscores/hyphens, and cannot reuse `input` or another step ID.
5. **Connect data with references.** Use `{"$ref":"input.path"}`, `{"$ref":"source.text"}` or nested selectors such as `{"$ref":"table.rows.0.score"}`. Target only earlier steps or input. Paths are not JSONPath: no bracket notation, wildcard, or prototype keys. Embed literal data containing reserved markers as `{"$literal": ...}` in the graph.
6. **Set gates and the output.** A step’s `when` must resolve to a Boolean. A false gate skips argument resolution and the delay, producing `null`. Reference the whole skipped result if returning a nullable field; do not dereference a child of a skipped step. Without `return` the runtime returns the last step. Use `quality.require` to stop on a violated invariant rather than reporting a misleading success.
7. **Validate, run, then verify.** Structural validation does not prove that referenced fields exist or that the source is correct. Test success, false branches and wrong input against independent expectations. Reuse a known-valid plan by changing only its inputs.

### Example: Check a Condition and Delay a Step

```json
{
  "action": "run",
  "input": {"path": "README.md", "minimumWords": 12},
  "trace": true,
  "plan": {
    "version": 1,
    "steps": [
      {"id": "source", "op": "files.read", "args": {"path": {"$ref": "input.path"}, "lines": 100}},
      {"id": "size", "op": "text.measure", "args": {"text": {"$ref": "source.text"}}},
      {"id": "ready", "op": "logic.compare", "args": {"operator": "gte", "left": {"$ref": "size.words"}, "right": {"$ref": "input.minimumWords"}}},
      {"id": "outline", "op": "docs.outline", "when": {"$ref": "ready"}, "afterMs": 100, "args": {"text": {"$ref": "source.text"}}}
    ],
    "return": {"ready": {"$ref": "ready"}, "wordsInWindow": {"$ref": "size.words"}, "headings": {"$ref": "outline"}}
  }
}
```

Here `wordsInWindow` is not the full-file word count if the file exceeds 100 lines. When the gate is false, `headings` is `null`, not an empty array, and the step does not wait. A gate known false for all inputs is often a sign that the plan is wrong. Workflows run steps sequentially; independent steps are not run in parallel. There is no built-in loop, dynamic operation lookup, subworkflow invocation, or retry step. Use a collection operation or approved host orchestration instead. Planning operations compute dependency layers, not process launches.

### Source and Result Semantics

| Use case | Select and verify |
|---|---|
| Read a precise source slice | `files.excerpt` takes a one-based `start` and a count `lines`. `files.read` returns `text`, `start` and `totalLines`. A trailing newline may yield a trailing empty line. `files.measure_text` counts Unicode letter/number groups in the requested window. |
| Provenance | `files.fingerprint` produces original byte count and SHA-256; `files.provenance` additionally decodes text and counts full-file lines from the same read. `integrity.sha256` hashes the UTF-8 representation of a string, not raw workspace bytes. A separate read later in a plan is not protected by a prior digest unless the workspace snapshot is fixed. |
| Repository inventory | `files.list` and `files.search` are bounded. Treat `truncated` as incomplete; search’s `skipped` can indicate unreadable, binary or oversized candidates. Never describe a bounded window as a whole-repository proof. |
| Tabular data | `data.csv` returns column names and string-valued cells. Use `data.column` with `numeric: true` for strict numeric conversion and `stats.describe` for summaries. Its standard deviation uses the population denominator. `data.filter` compares exact values, not coerced numbers. |
| Markdown and media | `docs.outline` recognizes Markdown ATX headings outside fences. `docs.references` extracts URL strings without visiting them. `media.inspect` reads supported PNG/WAV headers; it does not decode content or verify image/audio quality. |
| Agent handoff | `planning.frontier_file` expects a JSON object with `tasks` (each `{id,dependsOn}`) and `completed`. Review variant adds `reviewAbove` and returns `needsReview` when remaining is strictly greater. Cycles, missing dependencies and inconsistent completed tasks fail. |
| Local research screening | `research.shortlist_file` expects `records` with `{id,year,doi}` and a `fromYear/limit/doiOnly` policy. It returns sorted IDs and eligibility before the output limit; that is not an article quality judgment. |
| Integer observations | `analysis.distribution_file` expects integer `values` and a `threshold`; `atOrAbove` includes equality. It is not interchangeable with population statistics or an interpolated percentile. |
| Exact arithmetic | `math.scaled_ratio_file` binds `numerator`, positive `denominator`, `scale` and `places`. Results are formatted decimal strings with ties away from zero. The optional `scale` asserts the stored scale; it does not replace it. A recalculation explicitly requested with a different scale needs the primitive and separately bound operands. |
| System inventory | `os.debian_metadata_file` parses a single local Debian control paragraph; it reports installed KiB and dependency strings, not the installed system state. |
| Defensive security | `security.remediation_file` expects precollected records with `{id,dueDate,ransomware}` and `asOf`. Due dates include the as-of date. It reports deadlines, not vulnerability exploitability, and does not probe a system. |

Snapshot operations accept only declared overrides. Omit an override to preserve the file policy; do not pass `null` for an omitted typed argument. These operations reject invalid nested records even if the top-level schema is valid. Consult their exact points of implementation: [domain primitives](../services/code-workflow/domain-operations.mjs) and [snapshot bindings](../services/code-workflow/domain-contracts.mjs).

## Schedule and Operate Safely

Use the [shipped repository review schedule](../services/code-workflow/examples/repo-review.schedule.json) as a template. It reads a window from `README.md`, checks a word threshold, delays the optional Markdown outline by 100 ms and returns a small report. Test it without a daemon or a real wait for 2030:

```powershell
node services/code-workflow/examples/reference.mjs --kind schedule --id repo-review --run
```

A version-1 configuration contains 1–64 schedules (maximum 256 KiB). Each has a stable `id`, an `at` UTC timestamp with `Z`, one `plan` **or** `recipe` and optional `input`. Add integer `everyMs` (1 second to 30 days) for recurrence. `until` is inclusive and valid only with recurrence. Give each plan explicit dates, workspace and supervision. A proposed configuration is not installed merely because Qwen returned it.

```powershell
node services/code-workflow/scheduler-cli.mjs --config approved-schedules.json --state workflow-state.sqlite --workspace . --once
```

With `--once` the host checks due jobs and exits; omit it for the polling process. Keep a persistent SQLite ledger and stable IDs across restarts. The scheduler claims the latest eligible slot, not every missed slot. A claimed slot is not automatically retried after failure or process interruption; inspect logs and decide how to reconcile it. SQLite keeps claim/status, not a permanent archive of detailed reports. Use the host’s logging and artifact policies for retention. SDK tests can supply `stateFile: ":memory:"` and a virtual clock.

## Diagnose and Repair

| Symptom | Correct action |
|---|---|
| `INVALID_JSON`, `INVALID_REQUEST`, `INVALID_MODEL_COMMAND` | Check input encoding and envelope. Do not send a compact model draft to the runtime CLI. |
| `UNKNOWN_OPERATION`, `UNKNOWN_RECIPE`, `UNSUPPORTED` | Refresh the live catalog. Distinguish a missing capability from a misspelled ID. Do not construct an unapproved substitute. |
| `INVALID_WORKFLOW`, `INVALID_PLAN`, `BAD_REFERENCE` | Inspect the failing step and previous result shape. Match field names, types and optional flags; check null and forward refs. |
| `POLICY_CONFLICT`, `STEP_FAILED` | Preserve stored policy unless explicitly allowed to change it. Check workspace scope, file types, file condition and domain preconditions. For stale write digests, obtain a new review rather than silently retrying. |
| `INVALID_OUTPUT_SHAPE`, `INVALID_OUTPUT` | Separate invalid shape declarations from incorrect outputs. Use exact named fields backed by evidence, not literals containing fabricated answers. |
| `INPUT_LIMIT`, `INTERMEDIATE_LIMIT`, `OUTPUT_LIMIT` | Page the input and select fewer fields. Narrow early intermediates; a small final projection does not remove a large intermediate. |
| `TIMEOUT` or `CANCELLED` | Narrow the job or review a slow adapter. Confirm external state before retrying an operation with effects. |
| `INVALID_SCHEDULE` or `SCHEDULE_REVIEW_REQUIRED` | Correct dates or config, then route to the host review. Do not replace a date with a long-running wait. |

The default workflow deadline is 10 seconds, for all steps combined; `afterMs` and `time.wait` accept values up to 60 seconds but cannot bypass that deadline. The plans, inputs and resolved argument JSON are each bounded at 256 KiB, as is retained intermediate JSON in aggregate. The default response cap (including trace and envelope) is 16 KiB. It is not a limit in model tokens. Most native text workspace reads require files no larger than 128 KiB; the operation may impose a tighter limit. Paging a line window does not increase the maximum eligible file size.

The host sets the workspace. The default runtime CLI, scheduler CLI and FastMCP facade do not enable local writes. Paths must be workspace-relative and must not traverse parents, links or protected filenames. Use a dedicated approved workspace; these checks do not make a hostile filesystem a sandbox. Host-only `files.write_text` requires `allowWrite: true` and replaces an existing text file only if the approved raw SHA-256 still matches. Independently approve the new content and the original digest. It does not provide a multi-file transaction, automatic rollback, or proof that the content is safe.

## Add or Correct a Capability

1. **Choose the smallest change.** If the capability exists, fix a binding, a guard, a projection or a documentation example. Add a reusable plan before inventing a primitive. Add a primitive only when the operation cannot be expressed safely and reliably with existing contracts.
2. **Design the contract.** Choose a stable lowercase ID, explicit named arguments and bounded inputs. Put in/out units and return types in the descriptor and tests. Validate nested and cross-field data explicitly; declare optional controls and their meaning. When changing a public behavior, preserve existing semantics or introduce a versioned alternative.
3. **Register it at the right boundary.** Use `catalog.mjs` for generic in-process primitives, `workspace.mjs` for constrained file operations, or `domain-operations.mjs` plus `domain-contracts.mjs` for domain/snapshot policy. For a private capability, use the SDK’s `extensions` configuration; do not put implementation code or elevated privileges in workflow JSON. Make async providers honor the supplied abort signal. Keep permissions enforced at the executor, not in the model prompt.
4. **Add or fix a named recipe if it is reusable.** Edit the recipe library in `services/code-workflow/index.mjs`. Define required input names, overridable defaults, optional policy controls and a small explicit output. Test the recipe and its expanded workflow with the same bound inputs. If a custom graph should remain illustrative, add it to the example list instead of the recipe registry.
5. **Update the reference fixtures.** Add a positive snippet to `operationArgs` or bindings to `recipeInputs` in [reference-fixtures.mjs](../services/code-workflow/examples/reference-fixtures.mjs). Add a minimal, non-sensitive fixture and expected results for new complete workflows. Add independent golden vectors to `operation-matrix.test.mjs` for read-only native capabilities/recipes and test malformed data, type mismatches and negative branches separately. Changes to planner inference need dedicated planner tests; example output alone is not a contract.
6. **Regenerate and test.** Check review diffs for unintended semantic changes. Keep Markdown and JSON together with the source change. A release must requalify the affected paid or production paths separately; passing examples is not a hardware or model benchmark.

```powershell
node services/code-workflow/examples/reference.mjs --write
node services/code-workflow/examples/reference.mjs --check
node --test 'services/code-workflow/test/*.test.mjs'
```

For CI, a stale-reference failure means that a registry/schema/recipe/sample has changed without regenerating the checked-in reference. A coverage failure means at least one operation or recipe has no snippet, or a stale snippet names something no longer registered. No manual edit to the generated Markdown or JSON is needed.
