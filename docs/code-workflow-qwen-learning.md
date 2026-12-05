# Teaching Qwen Code Workflow at Low Cost

**Recommendation:** give the host a fast path for verified workflows, then train a small, removable Qwen adapter to choose and compose workflows when that fast path does not apply. Let the system learn new verified templates after review, but do not update model weights during production requests. This is a proposed design. No adapter training, VRAM fit, rollout or measured benefit is implied by this document.

## What Belongs Where

| Layer | What it should learn or store | Why |
|---|---|---|
| Approved template store | Stable intent and input contract, tested recipe or graph, output contract, registry revision and provenance. No private file contents. | An exact approved match can execute with no Qwen planning call. Edits are visible and reversible. |
| Qwen planner adapter | When to answer directly, select a named recipe, call one operation, compose a graph, ask for a missing operand or abstain. | Learns transferable selection and binding. A short compact draft can replace multiple model/tool exchanges. |
| Live capability reference | IDs, permissions, optional controls, types, descriptions and schemas. Retrieve a few relevant records for unfamiliar tasks. | New capabilities do not require retraining; availability depends on the deployed host, not on model memory. |
| Runtime and independent evaluator | Validation, computation, evidence, approval and pass/fail. | Valid syntax does not prove that the correct file was read, the correct policy applied or an effect authorized. |

Use the cheapest successful tier: **verified deterministic match → one short model draft with a narrowed catalog → bounded repair → unsupported or review**. Exact reuse is not a semantic search hit: verify intent, parameter and output contracts, policy, trust scope and live registry revision. For broad similarity, propose a template to the planner, not to the executor. A varying path, a changed threshold or permission can invalidate a previously good route. Measure a no-training retrieval baseline first so an adapter is not credited for savings caused by cache or retrieval.

### Example

The user asks in French to return the IDs of records in `path` using the screening policy already saved in that file. A verified template binds `path` and calls `research.screen_file`, projecting `ids`. If the user instead asks for both strict and relaxed counts, choosing that same one-result template is incorrect. Qwen should select a known comparison graph or compose one read and two screening steps. A new approved adapter or operation should be usable from its schema even if its ID was absent in supervised training.

## Teach the Model, Not the Benchmark

### 1. Collect and verify examples

Start with reviewed real local tasks across agent handoff, research, analysis, calculation, OS inventory, defensive security and code review. Include French and English; varying phrasing, structures, optional policies and output constraints; tasks with and without a fitting recipe; novel compositions; genuine irrelevant and unsupported requests. Use the [generated reference](code-workflow-reference.md) to seed syntax coverage only. Keep real inputs and independent assertions in an executor fixture store. Group near duplicates, shared sources and graph families **before** splitting. Hold out sources, compositions and newly registered IDs so changes can be measured out of distribution.

A training record should contain at least:

- sanitized request, declared input shape and result contract;
- allowed capability slice and version, and a stable reference to the executor fixture;
- reviewed compact target, or host route such as clarification or no workflow (the latter routes are not new compact grammar keys);
- verification results on additional unseen operand values, with code/exit status and immutable fixture hashes; and
- candidate provenance, policy scope and a group ID for de-duplication and split isolation.

Never put private documents, credentials, raw tool logs or test answers in prompts or training completions. A workflow using an answer literal must not qualify solely because its output happens to match a known case. Also verify the selected source, argument bindings, units, optional controls, requested result names and side-effect policy. Add counterfactuals that change the inputs while keeping the request template: change a threshold, a file digest, an as-of date or a dependency edge. Store the failing attempt separately as a hard negative only after inspecting its actual failure.

### 2. Supervised adapter first

Take the exact base checkpoint and tokenizer/chat template that correspond to the deployed model. Fine-tune a detachable low-rank adapter with a supervised objective on short assistant-only compact JSON targets and reviewed abstentions. Freeze the base and start with a small rank/search budget. Include ordinary non-tool examples to guard against tool overuse. Prefer training natural-language reasoning about what operation to select only insofar as it improves the short executable output; do not make a long rationale part of the production completion. Model response tags, constrained decoding, prefix caching and provider-side prompt caching are independent optimizations; verify support and meter them separately.

[LoRA](https://arxiv.org/abs/2106.09685) provides a parameter-efficient adapter method. [QLoRA](https://arxiv.org/abs/2305.14314) reduces base-weight training memory, but a published result on another architecture is not a fit guarantee for this checkpoint. The deployed inference preset `qwen3.8-flash-next-iq3_s` is not proof of a trainable checkpoint or that an inference quantization format can be used as the training base. Identify the exact source checkpoint, precision, tensor layout and license. For a MoE checkpoint, start by testing compatible shared projections without changing router or expert weights; active parameters per token do not equal all weights that must be resident or offloaded.

For the RTX 5090 (32 GiB), run a separate minimal forward/backward compatibility trial with batch 1, short contexts, measured peak allocated/reserved VRAM, and a compatible training stack. Check that the input checkpoint layout, CUDA kernels, low-rank injection, gradient flow and adapter export/reload work. Only then scale context, batch or trainable target modules; use accumulation and activation checkpointing if helpful and benchmark CPU offload before adopting it. The RTX 4080 Super’s 16 GiB does not merge into a 48 GiB heap; use it for an independent job unless an actual supported and measured sharding configuration warrants otherwise. If the full model cannot train locally, first use a smaller compatible planner with the same verified protocol. Do not equate that change with fine-tuning the deployed Qwen.

### 3. Learn from execution, offline

1. In shadow or explicit test traffic, capture compact candidate plans and minimal failure diagnostics. Archive only approved, scrubbed artifacts.
2. Try corrected and simplified plans in a disposable, read-only suite. Verify result and provenance on original and counterfactual fixtures. Feedback should distinguish wrong route, invalid syntax, bad binding, wrong policy, invalid projection, data/schema drift and lack of coverage.
3. Rank **only semantically equivalent valid plans** by measured end-to-end tokens, execution cost and graph complexity. Prefer a shorter recipe when semantics match; do not reward fewer steps over correctness. Store successful new patterns as proposed workflows.
4. Approve eligible templates for immediate reuse after regression tests. Periodically train an adapter candidate on a versioned mixture of newly approved cases and stable replay examples; use preference pairs or execution-guided ranking only if supervised adaptation plateaus. Do not optimize against public evaluation cases or give the model authority to promote itself.
5. Promote the adapter independently of the catalog. Keep a known-good model/adapter and template revision; a host must be able to disable suspect templates, unload the candidate and replay the rollback test.

This distinction between choosing a tool and using its results has precedent in [Toolformer](https://arxiv.org/abs/2302.04761). Here the verifier and the human or approved host policy, not the model’s self-judgment, decide which traces become teaching data.

## Compare Real Costs Before Promotion

Use the same model endpoint, prompts where applicable, fixtures, output contract, sampling settings, concurrency, and logging. Keep template-hit slices separate from model-required slices. Compare at least:

1. Qwen sequential without Code Workflow.
2. Current Qwen + Code Workflow planner with the same capabilities.
3. Current Qwen + filtered catalog and approved template reuse.
4. Adapted Qwen with the same retrieval/cache policy as 3, plus an ablation where both models must plan unfamiliar cases.
5. Equivalent MCP path where available, same intent and effects, measured as a separate comparator.

Report **exact outcome success**, unknown-case success, unsafe-action refusal, false accept/abstention, first-plan validity, evidence correctness, repair frequency, and no-tool-task regressions. Report actual provider input tokens, output tokens and any cached-token or reasoning-token fields supported by this endpoint; do not count JSON bytes as tokens or treat missing usage as zero. Include repair turns, final-model responses and failure costs. Report paired corrected results plus overall attempts, p50/p95 latency, model and executor time, joules per **successful** task (and separately for all attempts) and adapter peak VRAM. Say how energy was measured and what was outside the meter. Use paired differences and uncertainty, rather than one point estimate or an aggregate that hides per-role regressions.

Suggested release order: offline exact qualification → independent Codex review of a frozen receipt set → shadow traffic → explicitly approved canary → production. Choose acceptable confidence bounds, per-role margins and resource ceilings before seeing results. Never promote on syntax pass or lower tokens alone. Require no unapproved actions or evidence bypasses in policy tests, and guard against poorer outcomes on held-out tasks. Re-run each stage on the actual exported checkpoint and test disabling it. StratInfer’s existing [benchmark protocol](code-workflow-test-protocol.md) remains separate from this proposed training pipeline.

**First implementation milestone:** build the verified template/retrieval baseline and collect labeled execution errors; then train only if the residual cost of model planning justifies it. The aim is better planning competence and lower *effective* cost, not permanent memory of every tool name.
