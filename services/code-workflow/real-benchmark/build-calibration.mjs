import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

const domains = ["agent", "research", "analysis", "calculation", "os", "security", "coding"];
const hash = data => createHash("sha256").update(data).digest("hex");
const { values } = parseArgs({ options: { corpus: { type: "string" }, output: { type: "string" }, count: { type: "string", default: "24" } } });
const count = Number(values.count);
assert(values.corpus && values.output && Number.isSafeInteger(count) && count >= 12 && count <= 96);

async function writePinned(path, data) {
  try { await writeFile(path, data, { flag: "wx" }); }
  catch (error) {
    if (error.code !== "EEXIST") throw error;
    assert.deepEqual(await readFile(path), Buffer.from(data), "An existing calibration input has different bytes");
  }
}

await mkdir(join(values.output, "raw"), { recursive: true });
const summary = {};
for (const domain of domains) {
  const original = join(values.corpus, domain), output = join(values.output, domain);
  await mkdir(output, { recursive: true });
  const manifest = await readFile(join(original, "manifest.jsonl"), "utf8");
  const entries = manifest.trimEnd().split(/\r?\n/).map(line => ({ line, item: JSON.parse(line) }));
  assert(entries.length === 1000 && new Set(entries.map(({ item }) => item.id)).size === 1000);
  const strata = Object.entries(Object.groupBy(entries, ({ item }) => item.family)).sort(([left], [right]) => left.localeCompare(right, "en"));
  for (const [family, group] of strata) {
    assert(typeof family === "string" && family.length > 0);
    for (const entry of group) entry.rank = hash(`workflow-concurrency-v1:${domain}:${entry.item.id}`);
    group.sort((left, right) => left.rank.localeCompare(right.rank, "en"));
  }
  const selected = [];
  for (let round = 0; selected.length < count; round++) {
    for (const [, group] of strata) {
      if (group[round]) selected.push(group[round]);
      if (selected.length === count) break;
    }
  }
  if (domain !== "coding") {
    const snapshot = await readFile(join(original, "snapshot.json"));
    const seal = JSON.parse(snapshot);
    for (const [name, expected] of Object.entries(seal.files)) {
      assert(/^[a-z0-9_-]+\.[a-z0-9]+$/.test(name) && /^[a-f0-9]{64}$/.test(expected));
      const source = await readFile(join(values.corpus, "raw", name));
      assert.equal(hash(source), expected, "Upstream snapshot changed");
      await writePinned(join(values.output, "raw", name), source);
    }
    await writePinned(join(output, "snapshot.json"), snapshot);
  }
  const sample = selected.map(entry => entry.line).join("\n") + "\n";
  await writePinned(join(output, "manifest.jsonl"), sample);
  summary[domain] = { originalManifestHash: hash(manifest), calibrationManifestHash: hash(sample), cases: count,
    families: Object.fromEntries(Object.entries(Object.groupBy(selected, ({ item }) => item.family)).map(([family, group]) => [family, group.length])) };
}
await writePinned(join(values.output, "selection.json"), JSON.stringify({ method: "hash-ranked round robin by family, independent of success", domains: summary }, null, 2) + "\n");
console.log(JSON.stringify({ casesPerDomain: count, domains: summary }));
