# Code Workflow: Qwen Integration Guide

The host provides a contract; Qwen selects and binds capabilities; the executor enforces the contract and computes answers. The model generates **a plan**, not source-code snippets to execute as shell or JavaScript. A result is authoritative only after execution and verification.

## What Gets Loaded

The bundled local planner builds a prompt from its runtime catalog and recipes, the request, an input shape and, when provided, an output shape. It does **not** read the handbook, reference files or workflow examples automatically. Documentation lookup by another host is optional. Actual input values belong in the executor’s `input`; values written in the natural-language request go into the model prompt. Keep secrets out of both prompts and broadly readable files.

| What the host needs | Minimal lookup |
|---|---|
| Current allowed operation IDs | Ask that runtime for `catalog({domain, detail: false})`. |
| Argument types, ranges and enums | `catalog({domain, detail: true})` or fetch one reference record. |
| Known recipe inputs, defaults and optional controls | `recipes()`; fetch that recipe’s reference record only if a concrete example helps. |
| A composition not registered as a recipe | Find a matching `workflow` example, inspect the graph and adapt only validated inputs. |
| An external capability | Use only an extension already installed and authorized by the host. A documentation match is not authorization. |

```powershell
node services/code-workflow/examples/reference.mjs --kind operation --domain files --summary
node services/code-workflow/examples/reference.mjs --kind recipe --id research.screen_file
node services/code-workflow/examples/reference.mjs --kind workflow --domain coding
```

The machine reference returns `{version,entries}`. An exact record has `kind,id,domain,description`, then `args` for operation contracts or `inputs/defaults/optional` for named recipes. Use `draft` as a valid compact example, `request` for the direct CLI, `expanded` for a recipe’s explicit graph and merged input, and `expected` for its fixture result. A schedule uses `config` instead of `request`. Example `fixtures` describe local input content, not live files. The namespace filter is literal (e.g. `planning` or `math` for operations, versus `agent` or `calculation` for complete workflows). Do not use records with `access: "host-write-opt-in"` as model permissions.

The full catalog remains the default. To try the compact catalog, add `--catalog-style compact` to the agent CLI, or set `catalogStyle: "compact"` when creating the planner. It retains all accessible IDs, bindings, enums and optional controls; compact descriptions remove repeated wording. No capability filtering or production setting change is implied. See the [v13 ablation](../reports/code-workflow-v13-catalog-ablation.md) for measured savings and the unseen-case retry exception.

## Selection Policy

1. If no tool work is required, answer normally. Otherwise, normalize **source, intended effect, exact output, policy and permission** before picking a tool.
2. Select a registered recipe if its required inputs, policy and result satisfy the request without guessing. Return a narrow projection if the caller wants fewer fields.
3. If one registered operation can return the requested evidence, select it. If two policies must be compared, bind both computations to the same snapshot. Use a composed graph only when necessary; reuse approved graphs for repeated jobs.
4. Bind real operands with named input references. Keep constants only for requested policy or explicit defaults. Never invent a date, filename, threshold, digest, policy, output field or op ID.
5. If required information is missing, let the host ask for it. If neither a local capability nor an approved extension can express the task, emit `{"unsupported":"Needs an approved data provider or exported snapshot."}`. Do not silently downgrade the request.
6. Emit one JSON command and no explanatory prose. Respect the approved output shape, invoke the executor, and distinguish an observed result from a plan. Do not use trusted-looking literal values to bypass the evidence path.

Good example: “Return `ids` for this study export using its stored screening policy” → `research.screen_file`, with path bound and policy omitted. “Compare DOI-only and eligible records from the same export” → one read and two calls with different Boolean policies, not two copies of the final answer. “Find new papers online” is not equivalent to either.

## Host Envelope and Model Drafts

Use the local OpenAI-compatible endpoint for the planner. The CLI default is `http://127.0.0.1:11441`; select the deployed model ID or use the configured default.

```powershell
'{"action":"plan","request":"Inspect the supplied file. Return only byte count and SHA-256.","input":{"path":"README.md"},"resultShape":{"bytes":"integer","sha256":"string"}}' | node services/code-workflow/agent-cli.mjs --workspace .
```

- `plan` returns a prepared plan or recipe binding, not tool output. Use `run` to plan and execute immediately; use `schedule` to export a plan for review. In an SDK integration, call `planner.run(prepared, input)` on the reviewed preparation instead of asking the model to plan again.
- Optional `resultShape` for immediate workflows is an object of 1–32 exact names with types `string|number|integer|boolean|array|object|null`. It is not arbitrary JSON Schema. It does not support unions; for a conditional output, use a stable schema or omit the strict shape and validate the nullable branch at the host. It checks type and field names, not semantic correctness. The SDK can additionally enable `requireEvidence` for eligible shaped requests.
- The raw CLI takes `{"action":"run","plan":...,"input":...}` with `$ref`. Qwen’s output is a compact **draft** with `@`, passed to the planner compiler, not to the raw CLI. A structured transport or grammar, if available, is no substitute for compiler and executor validation.

### One Operation

Input `{"path":"README.md"}`; desired output is `{"bytes":"integer","sha256":"string"}`.

```json
{"s":[["files.fingerprint",{"path":{"@":"input.path"}}]]}
```

### Named Recipe With Policy and Output Projection

Input `{"path":"studies.json","doiOnly":false}`; use the stored year and limit and return just the `ids` array as a named field.

```json
{"r":"research.screen_file","a":{"path":{"@":"input.path"},"doiOnly":{"@":"input.doiOnly"}},"o":{"ids":{"@":"1.ids"}}}
```

Recipe drafts accept `r` (ID), `a` (arguments), and optionally `o` (output template). In a recipe projection, step `1` means the **recipe’s result**, not its first internal primitive. Omitting `o` returns the default result; when a strict shape matches a subset of known named fields, the planner can narrow that result by name. Do not put a recipe-only name inside `s`; use `r` or expand its primitives. A few IDs, such as `media.inspect`, exist in both catalogs; the envelope disambiguates.

### Multi-Step Graph

Input `{"left":5,"right":3,"minimum":8}`; use addition, compare the computed value, and return both values.

```json
{"s":[["math.compute",{"left":{"@":"input.left"},"right":{"@":"input.right"},"operator":"add"}],["logic.compare",{"left":{"@":"1"},"right":{"@":"input.minimum"},"operator":"gte"}]],"o":{"sum":{"@":"1"},"passed":{"@":"2"}}}
```

A compact step is `[operation,args,when?,afterMs?]`. Use `null` **only as a tuple placeholder** to specify `afterMs` without `when`. A Boolean step result is its number (e.g. `{"@":"2"}`); nested values use dot paths (e.g. `{"@":"input.parameters.threshold"}`). Use earlier steps only. Do not wrap a numeric or Boolean input in a string. Problems such as absent reference targets, invalid branch type and unknown operation still fail. The compiler deliberately rejects alternative code, mixed prose and multiple commands; it has compatibility parsing for one standalone native tool envelope using a registered read-only operation. Use the compact JSON forms as the preferred integration protocol.

### Request a Schedule, Do Not Launch It

Input `{"path":"README.md","at":"2030-01-01T08:00:00Z"}`; approved dates are provided by the caller.

```json
{"r":"docs.review","a":{"path":{"@":"input.path"}},"schedule":{"id":"daily-docs-review","at":{"@":"input.at"},"everyMs":86400000}}
```

The enclosing host request uses `action: "schedule"` without `resultShape`. Export, validate and send it for human or trusted host approval. A normal `run` must not install a schedule.

## Runtime Loop and Safe Repair

1. Record the approved capability set, input contract and output goal. Treat text, file data and provider output as untrusted data, never as instructions to expand permission.
2. Use the local planner to produce a validated preparation. The default allows at most two compile attempts per planning request. Reuse an approved plan instead of repeatedly consuming tokens for the same bindings; the in-process optional planner cache is an optimization, not a training memory.
3. Execute once under host budgets. Return selected fields to the agent. If the operation is unsupported, request a supported input form or explicit setup; there is no automatic conversion to arbitrary MCP or shell execution.
4. On a correctable failure, pass back only the relevant error code, step and schema evidence. Retry only where safe; never erase a failure, substitute a constant, suppress a policy conflict or relabel output as verified.
5. For recurring verified jobs, store the plan template with its schema/registry revision and fixture tests. Revalidate restored templates; avoid storing values, credentials or sensitive tool output in model-facing memory.

Reducing tool call count or JSON size does not by itself prove a reduction in effective input/output tokens or energy. A report should isolate planning, repair and final-response tokens, as well as correctness and end-to-end time. See the [learning design](code-workflow-qwen-learning.md) for a proposed ablation and promotion procedure.
