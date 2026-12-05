<div align="center">

# StratInfer

### Measured acceleration. Durable context. Supervised multi-agent inference.

**An RTX 5090-native inference and agent runtime for Qwen3.8-Flash-Next, built on
Strata and engineered for long-running local development.**

[Final comparison report](reports/stratinfer-final-operational-comparison-2026-11-18.md)
· [Reproducible results](RESULTS.md)
· [Long-session architecture](docs/long-coding-sessions.md)
· [Fast deterministic mode](docs/deterministic-runtime.md)
· [Code Workflow: local agent tool library](docs/code-workflow.md)
· [Code Workflow v13: 21,000-execution benchmark](reports/code-workflow-v13.md)
· [Code Workflow qualification: 1,000 use cases](reports/code-workflow-qualification-2026-11-29.md)

</div>

| Fixed decode | Fresh 122K prefill | C8 throughput | Median TTFT | Energy efficiency | Quality |
|---:|---:|---:|---:|---:|---:|
| **+8.05%** | **+14.80%** | **+16.19%** | **-11.64%** | **+9.43%** | **30/30 each** |

![StratInfer measured advantage over Strata stable](docs/assets/stratinfer-performance.svg)

**Code Workflow v13 — compact catalog.** On seven frozen domains, Workflow
produced **7,000/7,000 exact results** and used **22.14% fewer total tokens**
than the v12 full-catalog planner on the same cases. Against live v13 MCP
STDIO and sequential Qwen, it used **4.73% and 4.52% fewer tokens** on exact
metered pairs. Some roles still cost more: the
[complete report](reports/code-workflow-v13.md) shows gains and regressions,
and the [test protocol](docs/code-workflow-v13-test-protocol.md) explains how
to reproduce them. Compact mode is opt-in; these are task-level results, not
kernel or whole-system power claims.

## Why StratInfer

- **Faster where agent systems spend time:** decode, large fresh prompts and C2–C8
  concurrency all improve on the latest paired RTX 5090 battery.
- **Built to continue, not restart:** exact K/V parking, bounded host cache, durable SSD
  sessions, matrix retrieval and eight isolated specialist roles preserve project state.
- **Tools without permanent tax:** FastMCP and NOEMA are request-scoped, supervised and
  kept off ordinary turns.
- **Compose tools in code:** the local workflow library executes typed operations in one
  call and returns only selected results. Conditional steps and durable schedules do not
  require MCP.
- **Reproducible when required:** a separate fast deterministic profile passed 19/19
  sampled-output hashes while the normal high-throughput profile remains the default.
- **Evidence before claims:** 338 heavy inference requests, 60/60 combined quality checks,
  explicit rejected candidates and reversible Strata rollback.

> **Production position:** choose StratInfer for interactive coding, fresh long contexts,
> concurrent specialists and multi-day projects. Keep Strata stable as the low-complexity
> rollback path. See the
> [complete operational report](reports/stratinfer-final-operational-comparison-2026-11-18.md)
> for absolute values, scaling projections, limitations and long-term implications.

StratInfer is a measurement-first port of compatible
[DeepInfer](https://github.com/deepseek-ai/DeepInfer) ideas to
[Strata](https://github.com/Niko1221/Strata), Qwen3.8-Flash-Next and RTX 5090
(`sm_120`). It does not relabel SM100 datacenter kernels as consumer-GPU kernels:
features are accepted only when model, numerical and hardware invariants match, then
validated with reproducible benchmarks and rollback criteria.

## Current status

| Work item | Evidence | Verdict |
|---|---|---|
| Conversation cache and hot reload | 1,441 daily parking rejections to 0; lookup median -14.0%; 39.7K short-turn resumes 371-413 ms | Kept |
| KV cache `k8v4` | decode 91.4 to 98.7 tok/s; fresh prefill about -4.2% | Kept |
| Chunked GDN prefill | +0.6%, inside the measured +/-3% noise band | Rejected |
| Speculation depth sweep | spec5 -10.6%, spec3 -3.5% against spec4 | Rejected |
| Confidence-scheduled speculation | +0.1% in a calibrated 2,759-request simulation | Rejected as stated |
| RTX 5090 overlay A/B | +1.62% fixed decode; +1.43% fresh prefill; +3.72% to +6.72% concurrent throughput | Promising, sequential gain inside noise |
| Live Strata 0.1.45 vs StratInfer 0.1.54 | +9.19% fixed decode; +9.64% fresh prefill; +16.77% to +20.45% concurrent throughput | StratInfer selected; hot reload optimized in the follow-up |
| Strict JSON-Schema overlay | 4/4 `sm_120` tests and 6/6 constrained smoke outputs | Functional smoke passed |
| Fast deterministic runtime | 19/19 hashes across two seeds; 109.0 vs 126.8 tok/s (-14.0%); TTFT unchanged | Opt-in qualification mode; performance remains default |
| FastMCP coding tools | 6/6 tools; MOAI end-to-end; crash recovery; 28.8 ms median `git_status` | Active on StratInfer; request opt-in only |
| Packed grammar-mask CUDA kernel | median 7.931 us kernel-only; 94.652 us pinned upload plus kernel | Component result only |
| End-to-end constrained RTX 5090 throughput | final constrained cutover not run | Pending |
| Eight-agent long-session memory | 4 GiB RTX 4080 cap, 12 GiB host, 64 GiB SSD; live prefixed save/restore | Active; 24-hour and quota-pressure gates pending |
| NOEMA supervised control plane | 25/25 focused and 50/50 combined tests; latest heavy-load review `PASS` (0.89); exercised rollback; 10/10 strict tool calls | Active in `voice-balanced`; agent-max capacity qualified, endurance pending |
| Heavy Strata vs StratInfer load | 338 paired requests; +8.05% decode, +14.80% fresh prefill, +16.19% at concurrency 8, 60/60 quality | StratInfer retained; replay follow-up completed, cross-engine A/B to rerun |

Full measurements and caveats are in [`RESULTS.md`](RESULTS.md). The latest raw battery
and analysis are in [`reports/rtx5090-2026-10-31.md`](reports/rtx5090-2026-10-31.md).
The long-session report is
[`reports/long-session-memory-2026-11-01.md`](reports/long-session-memory-2026-11-01.md).
The live MOAI selector and voice-preservation validation are in
[`reports/moai-live-cutover-2026-11-01.md`](reports/moai-live-cutover-2026-11-01.md).
The complete deployed-engine comparison, including quality, TTFT, energy, concurrency,
long context and negative results, is
[`reports/strata-vs-stratinfer-2026-11-01.md`](reports/strata-vs-stratinfer-2026-11-01.md).
The active FastMCP deployment, security model and measured overhead are in
[`reports/fastmcp-2026-11-02.md`](reports/fastmcp-2026-11-02.md).
The hot-reload optimization, live deterministic profile and current trade-offs are in
[`reports/hot-reload-determinism-2026-11-18.md`](reports/hot-reload-determinism-2026-11-18.md).
Concrete coding, long-context, multi-agent, memory and MCP use cases with reproducible
projections are in
[`reports/stratinfer-vs-strata-use-cases-2026-11-02.md`](reports/stratinfer-vs-strata-use-cases-2026-11-02.md).

## DeepInfer capabilities

The overlay implements or validates the portable parts:

- strict JSON-Schema constrained decoding inside the verifier;
- position-keyed Philox sampling and an interleaving determinism test;
- opt-in request-boundary GPU synchronization and generated strict deterministic profiles;
- concurrency, exact replay, fixed-prompt, fresh-prompt, and schema-validity benchmarks;
- packed `sm_120` grammar masks with a GPU parity test;
- exact parked K/V on a helper RTX 4080, bounded SSD sessions, canonical context,
  matrix retrieval, and specialist-agent handoffs;
- opt-in FastMCP coding tools with read-only workspace access and bounded SSD memory;
- NOEMA campaigns with independent Codex checkpoint review, quarantined promotion,
  matrix memory and reversible worktrees;
- acceptance gates and reversible cutover tooling.

DeepInfer's FlashMLA, DeepGEMM, DeepEP, DeepSelect, TileLang, attention DP/CP,
MoE EP/EPLB, and YoCo kernels target different models, dtypes, and multi-GPU
topologies. They are mapped to native Strata equivalents rather than copied. See
[`docs/deepinfer-sm120-port.md`](docs/deepinfer-sm120-port.md) for the complete matrix.

## Repository layout

- `include/strata/` and `src/`: grammar, GGUF token handling, Philox, CUDA mask,
  parity tests, and patched Strata verifier sources.
- `patches/strata-integration.patch`: CMake, engine wiring, and Qwen3.6 sampler
  integration against the pinned Strata revision.
- `scripts/apply-to-strata.ps1`: clean preflight and overlay installation.
- `scripts/build-engine.bat`: CUDA 13.1, `120-real`, both engines, grammar tests,
  and standard/helper-device snapshot tests.
- `scripts/bench_*.mjs`: fixed, fresh, concurrency, replay, quality, energy, and grammar measurements.
- `scripts/summarize_comparison.mjs`: paired statistics and comparison summary.
- `scripts/long_session.mjs`: durable context and specialist-agent orchestration.
- `scripts/import-chatgpt-export.ps1`: provenance-preserving ChatGPT/Codex archive import.
- `scripts/verify_determinism.mjs`: serial versus interleaved output hashes.
- `scripts/make-deterministic-profile.mjs`: non-destructive strict-profile generation.
- `tools/stratinfer_fastmcp.py`: root-confined coding and durable-memory MCP tools.
- `scripts/enable-fastmcp.ps1`: backed-up, pinned FastMCP profile deployment.
- `scripts/bench_fastmcp.mjs`: plain, advertised-tools, and real-tool-call comparison.
- `services/noema/`: local campaign control plane, Codex app-server adapter, policy,
  memory, worktrees and tests.
- `tools/noema_control_fastmcp.py`: separate supervised campaign-control MCP tools.
- `configs/candidates/`: changes, acceptance criteria, rollback, and verdicts.
- `proto/`: Python reference automaton and simulations.

## Quick checks

These commands do not restart an engine:

```powershell
python proto/s1_grammar.py --selftest
python proto/s2_draftchain.py --runs 2000 --seed 7
node --check scripts/bench_concurrency.mjs
node --check scripts/bench_grammar.mjs
node --check scripts/bench_quality.mjs
node --check scripts/bench_efficiency.mjs
node --check scripts/verify_determinism.mjs
node --check scripts/make-deterministic-profile.mjs
node --check scripts/summarize_comparison.mjs
node --check scripts/bench_fastmcp.mjs
node --check scripts/project_use_cases.mjs
node scripts/project_use_cases.mjs
node --test scripts/tests/capacity-planner.test.mjs scripts/tests/context-memory.test.mjs scripts/tests/agent-orchestrator.test.mjs scripts/tests/deterministic-profile.test.mjs
python scripts/test-fastmcp.py --iterations 30
node scripts/bench_long_memory.mjs 2000 100
node scripts/audit.mjs --once
node --test services/noema/tests/*.test.mjs
python -m py_compile tools/noema_control_fastmcp.py
node scripts/bench_noema.mjs
node scripts/qualify_noema_live.mjs --campaign <campaign-id>
```

Live scripts use `STRATINFER_BASE`, defaulting to `http://127.0.0.1:11440`:

```powershell
$env:STRATINFER_BASE = "http://127.0.0.1:11440"
node scripts/bench_ab.mjs --label baseline --repeat 2
node scripts/bench_fresh.mjs --label baseline --tokens 16000 --trials 3
node scripts/bench_concurrency.mjs --levels 1,2,4 --trials 3 --tokens 256
node scripts/bench_replay.mjs --tokens 16000
node scripts/bench_quality.mjs --label baseline --trials 2 --tokens 512 --nonce baseline-v1
node scripts/bench_efficiency.mjs --label baseline --trials 5 --tokens 512
node scripts/bench_grammar.mjs --label unconstrained --trials 5 --tokens 512
node scripts/verify_determinism.mjs --expect-base http://127.0.0.1:11440 --seed 424242 --concurrency 4
node scripts/bench_fastmcp.mjs --trials 10
```

The validated MOAI deployment keeps the fallback Strata server on port `11440` and
serves StratInfer on port `11441`; set `STRATINFER_BASE` explicitly when benchmarking
that live profile. See [`docs/moai-engine-switch.md`](docs/moai-engine-switch.md).
Use a separate strict profile when byte-identical sampled output is required; its flags,
trade-offs, and validation procedure are in
[`docs/deterministic-runtime.md`](docs/deterministic-runtime.md).

## Apply the overlay

The installer refuses a dirty Strata checkout unless `-AllowDirty` is explicit.
Validate first, then apply:

```powershell
powershell -File scripts/apply-to-strata.ps1 `
  -StrataPath C:\src\Strata -CheckOnly
powershell -File scripts/apply-to-strata.ps1 `
  -StrataPath C:\src\Strata
```

The patch is pinned and validated against Strata commit `870aedd`. Review upstream
changes before applying it to another revision.

## Build for RTX 5090

Validated prerequisites:

- Visual Studio 2022 Build Tools;
- CUDA Toolkit 13.1;
- CMake and Ninja from `requirements-build.txt`;
- llama.cpp at the commit recorded by Strata's
  `<strata-checkout>\third_party\ggml\VERSION.txt` (`3cf0325` in the validated build).

```powershell
python -m pip install -r requirements-build.txt
$env:GGML = "C:\src\llama.cpp"
cmd /c scripts\build-engine.bat C:\src\Strata C:\build\strata-sm120
```

The build requests `CMAKE_CUDA_ARCHITECTURES=120-real`, produces `strata.exe` and
`strata-q36.exe`, then runs:

- `json_automaton_test`;
- `gguf_tokens_test`;
- `qwen35_philox_test`;
- `grammar_mask_parity`;
- `conversation_snapshot_test`, `conversation_snapshot_test_park_peer`, and the
  constrained-budget helper-GPU fallback variant.

The build also produces `peer_cache_bench.exe` for repeatable RTX 5090 to RTX 4080
copy measurements.

## Long coding sessions

The opt-in long-session profile keeps the model on RTX 5090, reserves up to 6,144 MiB
on RTX 4080 for exact parked K/V, 12 GiB of bounded host cache, and 64 GiB of SSD per
project. Eight isolated specialists share canonical context, resumable workflow state,
quality gates and explicit handoffs. The measured snapshot density sizes each role for a
128K-token working context without pretending that eight 524K contexts fit at once:

```powershell
node scripts/long_session.mjs init --project stratinfer `
  --objective "Improve StratInfer without losing accepted invariants"
node scripts/long_session.mjs plan --project stratinfer
node scripts/long_session.mjs status --project stratinfer
node scripts/long_session.mjs run --project stratinfer `
  --run-id change-001 --task "Implement and validate the next accepted change"
node scripts/long_session.mjs resume --project stratinfer --run-id change-001
```

The server must use the status command's `sessions_path` as `--slot-save-path`, with
parallel slots disabled. Use a dedicated server or a controlled cutover because a
session restore replaces the engine's current conversation. The `plan` command probes
RAM, helper VRAM and SSD before work starts and fails closed on an unsafe capacity plan.
Full setup, recovery and limits are in
[`docs/long-coding-sessions.md`](docs/long-coding-sessions.md). The
transactional MOAI deployment is documented in
[`docs/moai-engine-switch.md`](docs/moai-engine-switch.md).
The eight-agent sizing, matrix benchmark, live save/restore proof and remaining endurance
gates are in
[`reports/multi-agent-capacity-2026-11-10.md`](reports/multi-agent-capacity-2026-11-10.md).

Existing ChatGPT history can be indexed into the long-session and FastMCP memories
without retraining or stopping the engine. The importer keeps selected visible branches,
excludes account PII and marks every record as untrusted historical context. See
[`docs/chatgpt-memory-import.md`](docs/chatgpt-memory-import.md).

## FastMCP coding tools

StratInfer starts one pinned FastMCP 1.26 stdio child with six tools: live runtime
status, code search, bounded file reads, Git status, SSD memory insertion and SSD memory
recall. The workspace tools are read-only and cannot escape the configured root. The
memory database is separate and capped at 32 GiB.

MCP is request-scoped. Normal OpenAI-compatible requests are unchanged; an agent opts in
with `"strata_mcp": true`. This is important because advertising the six schemas adds a
measured 792 prompt tokens even when no tool is called. Setup, request examples,
security limits, measurements and rollback are in [`docs/fastmcp.md`](docs/fastmcp.md).

## NOEMA supervised collaboration

NOEMA adds durable campaigns, immutable checkpoints, independent Codex app-server
reviews, human approval records, confined Git worktrees, R0-R4 promotion policy,
hybrid FTS5/matrix memory and signed skill quarantine. It binds to loopback and stores
its token and runtime state outside Git.

Campaign completion is fail-closed: the current checkpoint needs a current Codex
`PASS` and a valid event chain. The final live qualification passed 48/48 tests, a
functional TTS-to-ASR round trip before and after a double text-engine switch, and an
exercised rollback to the original six-tool MCP profile and back.

The RTX 4080 has two measured profiles: `voice-balanced` keeps ASR/TTS resident and
caps helper K/V at 4 GiB; `agent-max` requires voice to be stopped and sizes an up-to
10 GiB cache only from measured free VRAM while preserving 4 GiB. The current live
profile is `voice-balanced`. `agent-max` reaches 10 GiB only after MOAI first switches
to Strata, drains the existing helper allocation, releases voice and refreshes telemetry.

Setup, APIs, security boundaries, resource cutover and recovery are documented in
[`docs/noema-collaboration.md`](docs/noema-collaboration.md). Executed results and open
gates are in
[`reports/noema-implementation-2026-11-17.md`](reports/noema-implementation-2026-11-17.md).
Live activation, corrections, benchmarks, trade-offs and rollback are in
[`reports/noema-live-benchmarks-2026-11-18.md`](reports/noema-live-benchmarks-2026-11-18.md).
The latest matched heavy-load comparison, including MCP/NOEMA load and the readiness
correction, is in
[`reports/heavy-strata-vs-stratinfer-2026-11-18.md`](reports/heavy-strata-vs-stratinfer-2026-11-18.md).

`CUDA_ARCH` defaults to `120-real`; set `CUDA_ARCH=89-real` only for a separate Ada
functional-smoke build. Use a clean build after changing overlay headers.

## Enable structured output

Grammar mode is opt-in and startup-scoped:

```powershell
$env:STRATA_GRAMMAR_SCHEMA = "C:\schemas\response.schema.json"
```

The adversarial benchmark schema is available at
`configs/schemas/battery-schema.json`; use it on a separate test profile before running
`bench_grammar.mjs` as the constrained arm.

Unset means the original path is unchanged. The supported strict subset is `object`,
`array`, `string`, `number`, `boolean`, `null`, `enum`, `properties`, `required`,
`items`, and `additionalProperties`. Unsupported schema features fail closed.

Current constraints are deliberate:

- one schema per process, not a per-request protocol field;
- one serial, single-GPU request stream;
- no batch slots, pipeline windows, or layer split in grammar mode;
- JSON Schema only; regex and EBNF are not implemented;
- no end-to-end throughput claim until the 10,000-sample live gate passes.

The six-case adversarial smoke passes 6/6 after dead-end key, escape, Unicode-prefix,
and exhausted-property transitions were fixed. This is not the 10,000-sample gate.

See [`docs/rfc-structured-outputs.md`](docs/rfc-structured-outputs.md) for exact
semantics, speculative-row handling, and acceptance gates.

## Measurement rules

1. Establish a repeated baseline and noise band first.
2. Write acceptance criteria and rollback before a cutover.
3. Use fresh prompts for prefill and fixed prompts for decode regressions.
4. Separate component microbenchmarks from end-to-end claims.
5. Never restart the live engine without an explicit cutover window.
6. Publish negative results.

The full protocol is in [`docs/methodology.md`](docs/methodology.md).

## Attribution

Files derived from Strata remain under Strata's MIT terms; see `LICENSE.Strata`.
The StratInfer grammar, harness, and integration overlay are provided under `LICENSE`.
