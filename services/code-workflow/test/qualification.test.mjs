import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtempDisposable, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createWorkflow } from "../index.mjs";
import { createPrimitives } from "../real-benchmark/primitives.mjs";
import { executeReference, loadCorpus, referencePlan, resultDiagnosis, verifyPreflight } from "../real-benchmark/qualification.mjs";

test("provenance, reference plans and exact windows preserve bytes and distinguish full-file lines", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "workflow-oracle-"));
  const directory = join(temp.path, "repo"), file = "text.txt", path = "repo/" + file;
  await mkdir(directory);
  const bytes = Buffer.from("un\r\ndeux\r\ntrois\r\nquatre\r\ncinq 🌊\r\nsix\r\nsept\r\nhuit\r\nneuf\r\ndix\r\nonze\r\ndouze\r\n");
  await writeFile(join(directory, file), bytes);
  const expected = { bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"), totalLines: 13 };
  const blob = createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
  const manifest = join(temp.path, "manifest.jsonl");
  const item = {
    id: "artifact-0001", family: "artifact-integrity", request: "Check file provenance.", input: { path }, expected,
    provenance: { source: "repo", path: file, revision: "c".repeat(40), blob, sha256: expected.sha256 },
  };
  await writeFile(manifest, JSON.stringify(item) + "\n");
  const options = { workspace: temp.path, manifest, limit: 1 };
  const admitted = await loadCorpus(options);
  const engine = createWorkflow({ workspace: temp.path }), direct = createPrimitives(temp.path);
  assert.deepEqual((await engine.runRecipe("artifact.provenance", { path })).result, expected);
  assert.deepEqual((await engine.runRecipe("source.window", { path, start: 5, lines: 8 })).result, {
    excerpt: "cinq 🌊\nsix\nsept\nhuit\nneuf\ndix\nonze\ndouze", totalLines: 13,
  });
  assert.deepEqual((await engine.runRecipe("source.word_count", { path, lines: 5 })).result, { words: 5, totalLines: 13 });
  const oracle = referencePlan(item.family);
  assert.deepEqual(await executeReference(oracle, item.input, direct.call, AbortSignal.timeout(1000)), expected);
  assert.deepEqual(resultDiagnosis(expected, { ...expected, totalLines: 1 }), { kind: "object", missing: [], unexpectedCount: 0, differing: ["totalLines"] });
  assert.deepEqual(resultDiagnosis(expected, { ...expected, totalLines: "13" }).typeDiffering,
    [{ field: "totalLines", expected: "integer", actual: "string" }]);
  const receipt = join(temp.path, "oracle.json");
  const fingerprint = "a".repeat(64);
  await writeFile(receipt, JSON.stringify({ protocol: "artifact-oracle-v1", manifestHash: admitted.manifestHash,
    selectionHash: admitted.selectionHash, suiteFingerprint: fingerprint, cases: 1, mcpTools: 34, exact: { workflow: 1, mcp: 1, sequential: 1 } }));
  await verifyPreflight(receipt, admitted, fingerprint, 34);
  await assert.rejects(() => verifyPreflight(receipt, admitted, "b".repeat(64), 34), /stale preflight/);
  await writeFile(manifest, JSON.stringify({ ...item, expected: { ...expected, totalLines: "13" } }) + "\n");
  await assert.rejects(() => loadCorpus(options), /totalLines.*integer/);
  await writeFile(manifest, JSON.stringify({ ...item, provenance: { ...item.provenance, blob: "d".repeat(40) } }) + "\n");
  await assert.rejects(() => loadCorpus(options), /does not match Git blob/);
});

test("public snapshot qualification rejects upstream, artifact and primary record substitution", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "workflow-domain-oracle-"));
  const hash = bytes => createHash("sha256").update(bytes).digest("hex");
  const workspace = join(temp.path, "calculation", "workspace"), raw = join(temp.path, "raw");
  const source = "test-source", origin = "https://example.test/public-data";
  await mkdir(join(workspace, source), { recursive: true });
  await mkdir(raw);
  const rawInput = join(raw, "records.json"), archive = '[{"population":5,"area":8}]';
  await writeFile(rawInput, archive);
  const receipt = { source, origin, files: { "records.json": hash(archive) } };
  const manifest = join(temp.path, "calculation", "manifest.jsonl");
  await writeFile(join(temp.path, "calculation", "snapshot.json"), JSON.stringify(receipt));
  const relative = source + "/sample.json", localAsset = join(workspace, relative);
  const content = JSON.stringify({ numerator: 5, denominator: 8, scale: 1, places: 2 });
  await writeFile(localAsset, content);
  const item = { id: "artifact-0001", family: "calculation-density", request: "Return the fixed decimal value.", input: { path: relative }, expected: { value: "0.63" },
    provenance: { kind: "public-snapshot", source, origin, revision: hash(JSON.stringify(Object.entries(receipt.files))), path: "sample.json",
      sha256: hash(content), record: "record-1", records: ["record-1"] } };
  await writeFile(manifest, JSON.stringify(item) + "\n");
  const corpus = await loadCorpus({ workspace, manifest, limit: 1 });
  assert.equal(corpus.domain, "calculation");
  assert.equal(corpus.cases[0].referenceSteps, 3);
  const direct = createPrimitives(workspace);
  assert.deepEqual(await executeReference(referencePlan(item.family), item.input, direct.call), item.expected);
  await writeFile(rawInput, archive + " ");
  await assert.rejects(() => loadCorpus({ workspace, manifest, limit: 1 }), /Frozen upstream data changed/);
  await writeFile(rawInput, archive);
  await writeFile(localAsset, content + " ");
  await assert.rejects(() => loadCorpus({ workspace, manifest, limit: 1 }), /Artifact SHA-256 changed/i);
  await writeFile(localAsset, content);
  await writeFile(manifest, JSON.stringify({ ...item, provenance: { ...item.provenance, record: "alternate" } }) + "\n");
  await assert.rejects(() => loadCorpus({ workspace, manifest, limit: 1 }), /Invalid snapshot case identity/);
});
