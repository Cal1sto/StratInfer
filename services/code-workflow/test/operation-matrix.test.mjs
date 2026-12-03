import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempDisposable, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createWorkflow } from "../index.mjs";
import { snapshotTools } from "../domain-contracts.mjs";
import { openBenchmarkMcp } from "../real-benchmark/mcp-transport.mjs";
import { createPrimitives } from "../real-benchmark/primitives.mjs";

const sha = content => createHash("sha256").update(content).digest("hex");
const python = process.env.WORKFLOW_TEST_PYTHON || "python";
const mcpAvailable = spawnSync(python, ["-c", "import mcp"], { windowsHide: true }).status === 0;
const plan = (op, args) => ({ version: 1, steps: [{ id: "value", op, args }] });

async function fixtures(directory) {
  const text = "# Île\r\npomme_2\r\n", path = "book.md";
  await writeFile(join(directory, path), text);
  await writeFile(join(directory, "book.json"), '{"section":["île",2]}\n');
  const png = Buffer.alloc(33);
  Buffer.from("89504e470d0a1a0a0000000d49484452", "hex").copy(png);
  png.writeUInt32BE(8, 16);
  png.writeUInt32BE(12, 20);
  png[24] = 8;
  await writeFile(join(directory, "cover.png"), png);
  const original = { bytes: Buffer.byteLength(text), sha256: sha(text) };
  const cases = {
    "files.list": [{ suffix: ".md" }, { files: [path], truncated: false }],
    "files.read": [{ path, start: 2, lines: 1 }, { start: 2, totalLines: 3, text: "pomme_2" }],
    "files.read_json": [{ path: "book.json" }, { section: ["île", 2] }],
    "files.excerpt": [{ path, start: 2, lines: 1 }, { excerpt: "pomme_2", totalLines: 3 }],
    "files.measure_text": [{ path, lines: 1 }, { words: 1, totalLines: 3 }],
    "files.search": [{ query: "pomme", suffix: ".md" }, { hits: [{ path, line: 2, column: 1, snippet: "pomme_2" }], truncated: false, skipped: 0 }],
    "files.fingerprint": [{ path }, original],
    "files.provenance": [{ path }, { ...original, totalLines: 3 }],
    "media.inspect": [{ path: "cover.png" }, { format: "png", width: 8, height: 12, bits: 8, bytes: 33 }],
    "text.measure": [{ text }, { bytes: Buffer.byteLength(text), lines: 3, words: 3 }],
    "text.lines": [{ text: "a\nb\nc", start: 2, count: 2 }, "b\nc"],
    "text.replace": [{ text: "a.a", find: ".", replacement: "$&" }, "a$&a"],
    "text.compare": [{ left: "a\nb", right: "a\nc" }, { equal: false, firstDifference: 2, leftLines: 2, rightLines: 2 }],
    "docs.outline": [{ text: "# visible\n```\n# hidden\n```\n## next ##\n# " + "a".repeat(239) + "🌊" },
      [{ line: 1, level: 1, title: "visible" }, { line: 5, level: 2, title: "next" }, { line: 6, level: 1, title: "a".repeat(239) }]],
    "docs.references": [{ text: "See https://example.com/a. See https://example.com/a!" }, ["https://example.com/a"]],
    "code.todos": [{ text: "let value = 0;\n  // FIXME: test" }, [{ line: 2, text: "// FIXME: test" }]],
    "code.inventory": [{ files: ["README", "cat.JS", "dog.js"] }, { count: 3, extensions: { "(none)": 1, js: 2 } }],
    "data.json": [{ text: '{"count":2}' }, { count: 2 }],
    "data.csv": [{ text: "name,value\n\"blue, green\",2" }, { columns: ["name", "value"], rows: [{ name: "blue, green", value: "2" }] }],
    "data.column": [{ rows: [{ mass: "2e1" }], field: "mass", numeric: true }, [20]],
    "data.project": [{ rows: [{ name: "chip", count: 2 }], fields: ["count"] }, [{ count: 2 }]],
    "data.filter": [{ rows: [{ qty: 2 }, { qty: "2" }, {}], field: "qty", equals: 2 }, [{ qty: 2 }]],
    "data.frequency": [{ values: [true, "yes", true, null] }, [{ value: true, count: 2 }, { value: "yes", count: 1 }, { value: null, count: 1 }]],
    "stats.describe": [{ values: [1, 3] }, { count: 2, min: 1, max: 3, mean: 2, median: 2, standardDeviation: 1 }],
    "math.compute": [{ left: 3, right: 2, operator: "power" }, 9],
    "math.convert": [{ value: 2, from: "min", to: "s" }, 120],
    "time.delta": [{ start: "2026-01-01T00:00:00.000Z", end: "2026-01-01T00:00:01.500Z" }, 1.5],
    "time.wait": [{ milliseconds: 0 }, true],
    "logic.compare": [{ left: 8, right: 12, operator: "lt" }, true],
    "logic.all": [{ values: [true, false] }, false],
    "logic.any": [{ values: [false, true] }, true],
    "logic.not": [{ value: true }, false],
    "integrity.sha256": [{ text: "source" }, sha("source")],
    "planning.order": [{ tasks: [{ id: "compile", dependsOn: ["prepare"] }, { id: "prepare", dependsOn: [] }] }, { layers: [["prepare"], ["compile"]] }],
    "quality.binary": [{ expected: [true, false], predicted: [true, true] }, {
      truePositive: 1, falsePositive: 1, trueNegative: 0, falseNegative: 0,
      accuracy: 0.5, precision: 0.5, recall: 1, f1: 2 / 3,
    }],
    "quality.equal": [{ left: { name: "x", count: 1 }, right: { count: 1, name: "x" } }, true],
    "quality.require": [{ condition: true, message: "contract" }, true],
    "planning.frontier": [{ tasks: [{ id: "review", dependsOn: ["build"] }, { id: "prepare+core", dependsOn: [] },
      { id: "build", dependsOn: ["prepare+core"] }], completed: ["prepare+core"] }, { ready: ["build"], layers: [["build"], ["review"]], remaining: 2 }],
    "planning.frontier_review": [{ tasks: [{ id: "review", dependsOn: ["build"] }, { id: "build", dependsOn: [] }], completed: [], reviewAbove: 1 },
      { ready: ["build"], layers: [["build"], ["review"]], remaining: 2, needsReview: true }],
    "research.shortlist": [{ records: [{ id: "MED:2", year: 2024, doi: "" }, { id: "MED:3", year: 2023, doi: "10.0/a" },
      { id: "MED:1", year: 2024, doi: "10.0/b" }], fromYear: 2023, limit: 1, doiOnly: true }, { ids: ["MED:1"], eligible: 2 }],
    "analysis.distribution": [{ values: [11, -1, 4, 5], threshold: 5 }, { count: 4, min: -1, max: 11, median: 4.5, atOrAbove: 2 }],
    "math.scaled_ratio": [{ numerator: -3, denominator: 8, scale: 1, places: 2 }, { value: "-0.38" }],
    "os.debian_metadata": [{ text: "Package: test+lib\r\nVersion: 1:2\r\nArchitecture: all\r\nInstalled-Size: 42\r\nDepends: base,\r\n helper\r\n" },
      { package: "test+lib", version: "1:2", architecture: "all", installedKiB: 42, depends: "base, helper", preDepends: "" }],
    "security.remediation_queue": [{ records: [{ id: "CVE-2024-1111", dueDate: "2024-02-29", ransomware: "Known" },
      { id: "CVE-2023-2222", dueDate: "2024-02-28", ransomware: "Unknown" }, { id: "CVE-2023-3333", dueDate: "2024-03-01", ransomware: "Known" }],
      asOf: "2024-02-29" }, { dueIds: ["CVE-2023-2222", "CVE-2024-1111"], knownRansomwareDue: 1, pending: 1 }],
  };
  for (const [fileOp, { op, source }] of Object.entries(snapshotTools)) {
    const [args, expected] = cases[op];
    const file = fileOp + (source === "text" ? ".txt" : ".json");
    await writeFile(join(directory, file), source === "text" ? args.text : JSON.stringify(args));
    cases[fileOp] = [{ path: file }, expected];
  }
  return cases;
}

async function check(invoke, cases) {
  for (const [op, [args, expected]] of Object.entries(cases)) {
    assert.deepEqual(await invoke(op, args), { ok: true, result: expected }, op);
    const invalid = await invoke(op, { ...args, unexpectedParameter: true });
    assert.equal(invalid.ok, false, op + " accepted an unknown argument");
    assert.equal(invalid.error.code, "INVALID_WORKFLOW", op);
  }
}

function capture(invoke) {
  return async (...args) => {
    try { return await invoke(...args); }
    catch (error) { return { ok: false, error: { code: error.code } }; }
  };
}

test("the entire read-only operation inventory is covered in the Workflow and direct paths", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "workflow-operation-matrix-"));
  const cases = await fixtures(temp.path);
  const runtime = createWorkflow({ workspace: temp.path });
  const direct = createPrimitives(temp.path);
  assert.deepEqual(runtime.catalog().map(entry => entry.id).sort(), Object.keys(cases).sort(), "a new operation requires an oracle vector");
  await check(capture((op, args) => runtime.run(plan(op, args))), cases);
  await check(capture(direct.call), cases);
});

test("the same entire read-only inventory and input rejections traverse real MCP STDIO", { skip: !mcpAvailable, timeout: 25_000 }, async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "workflow-operation-mcp-"));
  const cases = await fixtures(temp.path);
  const runtime = createWorkflow({ workspace: temp.path });
  const mcp = await openBenchmarkMcp({ workspace: temp.path, python, catalog: runtime.catalog() });
  try {
    await check((op, args) => mcp.call(op, args, AbortSignal.timeout(5000)), cases);
    const [ratio] = cases["math.scaled_ratio_file"];
    const bad = await mcp.call("math.scaled_ratio_file", { ...ratio, scale: 99 }, AbortSignal.timeout(5000));
    assert.equal(bad.ok, false);
    assert.equal(bad.error.code, "POLICY_CONFLICT");
  }
  finally { await mcp.close(); }
});

test("every shipped recipe executes with an explicit expected result", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "workflow-recipe-matrix-"));
  const operations = await fixtures(temp.path);
  const wav = Buffer.alloc(44 + 16_000);
  wav.write("RIFF", 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16_000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write("data", 36); wav.writeUInt32LE(16_000, 40);
  await writeFile(join(temp.path, "voice.wav"), wav);
  const path = "book.md", artifact = operations["files.fingerprint"][1];
  const domainRecipes = {
    "agent.prepare": "planning.frontier", "research.screen_file": "research.shortlist", "analysis.summarize_file": "analysis.distribution",
    "math.ratio_file": "math.scaled_ratio", "os.inspect_package": "os.debian_metadata", "security.review_deadlines": "security.remediation_queue",
  };
  const cases = {
    "repo.inventory": [{ path: "." }, { counts: { count: 18, extensions: { json: 7, md: 1, png: 1, txt: 8, wav: 1 } }, partial: false }],
    "repo.triage": [{ path: ".", query: "pomme" }, { ...operations["files.search"][1], skipped: 2 }],
    "source.review": [{ path }, { totalLines: 3, markers: [] }],
    "source.window": [operations["files.excerpt"][0], operations["files.excerpt"][1]],
    "source.word_count": [operations["files.measure_text"][0], operations["files.measure_text"][1]],
    "artifact.provenance": [{ path }, { ...artifact, totalLines: 3 }],
    "docs.review": [{ path }, { headings: [{ line: 1, level: 1, title: "Île" }], urls: [], totalLines: 3 }],
    "docs.references": operations["docs.references"],
    "csv.summary": [{ text: "score\n1\n3", field: "score" }, operations["stats.describe"][1]],
    "csv.frequency": [{ text: "color\nblue\nred\nblue", field: "color" }, [{ value: "blue", count: 2 }, { value: "red", count: 1 }]],
    "media.inspect": operations["media.inspect"],
    "media.duration": [{ path: "voice.wav" }, 1],
    "tasks.order": operations["planning.order"],
    "eval.binary": operations["quality.binary"],
    "quality.verify": [{ path, sha256: artifact.sha256 }, { verified: true, artifact }],
  };
  for (const [recipe, op] of Object.entries(domainRecipes)) {
    const [args, expected] = operations[op], asset = `${recipe}.txt`;
    await writeFile(join(temp.path, asset), args.text ?? JSON.stringify(args));
    cases[recipe] = [{ path: asset }, expected];
  }
  const [graph, frontier] = operations["planning.frontier"];
  await writeFile(join(temp.path, "gate.txt"), JSON.stringify({ ...graph, reviewAbove: 1 }));
  cases["agent.prepare_and_gate"] = [{ path: "gate.txt" }, { ...frontier, needsReview: true }];
  const runtime = createWorkflow({ workspace: temp.path });
  assert.deepEqual(runtime.recipes().map(recipe => recipe.id).sort(), Object.keys(cases).sort(), "a new recipe requires an oracle vector");
  for (const [id, [input, expected]] of Object.entries(cases)) {
    assert.deepEqual((await runtime.runRecipe(id, input)).result, expected, id);
  }
});

test("new roles reject invalid nested records, dates, arithmetic and graphs", async () => {
  const runtime = createWorkflow();
  const invalid = [
    ["planning.frontier", { tasks: [{ id: "first", dependsOn: ["first"] }], completed: [] }, /cycle/],
    ["planning.frontier", { tasks: [{ id: "first", dependsOn: ["missing"] }], completed: [] }, /outside/],
    ["planning.frontier", { tasks: [{ id: "first", dependsOn: ["parent"] }, { id: "parent", dependsOn: [] }], completed: ["first"] }, /incomplete/],
    ["research.shortlist", { records: [{ id: "MED:1", year: 2024, doi: null }], fromYear: 2000, limit: 1, doiOnly: false }, /Invalid/],
    ["analysis.distribution", { values: [1.5], threshold: 0 }, /integer observations/],
    ["math.scaled_ratio", { numerator: 7, denominator: 0, scale: 1, places: 3 }, /denominator/],
    ["os.debian_metadata", { text: "Package: sample\npackage: alternate" }, /duplicate/],
    ["security.remediation_queue", { records: [], asOf: "2026-02-29" }, /Invalid calendar date/],
  ];
  for (const [op, args, expected] of invalid) await assert.rejects(() => runtime.run(plan(op, args)), expected);
});

test("snapshot tools apply only declared policy overrides and do not rewrite the input", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "workflow-snapshot-policy-"));
  const runtime = createWorkflow({ workspace: temp.path });
  const path = "articles.json";
  await writeFile(join(temp.path, path), JSON.stringify({ records: [{ id: "MED:1", year: 2025, doi: "" }], fromYear: 2025, limit: 3, doiOnly: true }));
  assert.deepEqual((await runtime.run(plan("research.shortlist_file", { path }))).result, { ids: [], eligible: 0 });
  assert.deepEqual((await runtime.run(plan("research.shortlist_file", { path, doiOnly: false }))).result, { ids: ["MED:1"], eligible: 1 });
  await assert.rejects(() => runtime.run(plan("research.shortlist_file", { path, records: [] })), /Invalid operation arguments/);
  assert.deepEqual((await runtime.run(plan("research.shortlist_file", { path }))).result, { ids: [], eligible: 0 });
});
