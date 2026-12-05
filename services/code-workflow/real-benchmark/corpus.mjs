import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: {
  source: { type: "string", multiple: true }, workspace: { type: "string" }, manifest: { type: "string" },
  count: { type: "string", default: "1000" },
} });
const count = Number(values.count);
assert(values.workspace && values.manifest && values.source?.length >= 2 &&
  Number.isInteger(count) && count > 0 && count <= 1000,
"Provide --workspace DIR --manifest FILE and at least two --source name=local-git-checkout");

const workspace = resolve(values.workspace);
const sha256 = content => createHash("sha256").update(content).digest("hex");
const git = (root, ...args) => execFileSync("git", ["-C", root, ...args], { windowsHide: true, maxBuffer: 80 * 1024 * 1024 });
const supported = /\.(?:md|rst|mjs|cjs|js|ts|tsx|py|c|h|cc|hpp|cpp|cmake|rs|go|json|toml|yaml|yml|ps1|sh|txt)$/i;
const excluded = /(?:^|\/)(?:vendor|third_party|third-party|node_modules|extern|fixtures|assets|archive|tokenizer|logs?|checkpoints?|secrets?|credentials?)(?:\/|\.|$)|(?:^|\/)[.]|[.](?:key|pfx|pem)$/i;
const decoder = new TextDecoder("utf-8", { fatal: true });

function eligible(tree) {
  return tree.toString("utf8").split("\0").flatMap(entry => {
    const match = /^(100644|100755) blob ([0-9a-f]{40,64}) +([0-9]+)\t(.+)$/u.exec(entry);
    if (!match) return [];
    const [, , blob, length, file] = match;
    if (!supported.test(file) || excluded.test(file) || file.split("/").some(part => !/^[a-z0-9_][a-z0-9_. -]*$/i.test(part) ||
      /[ .]$/.test(part) || /^(?:con|aux|nul|prn|com[1-9]|lpt[1-9])(?:[.]|$)/i.test(part))) return [];
    const size = Number(length);
    return size >= 350 && size <= 6000 ? [{ blob, file, size, order: sha256(file) }] : [];
  }).sort((left, right) => left.order.localeCompare(right.order));
}

function batch(root, entries) {
  if (!entries.length) return [];
  const task = spawnSync("git", ["-C", root, "cat-file", "--batch"], {
    input: entries.map(entry => entry.blob).join("\n") + "\n", windowsHide: true, maxBuffer: 64 * 1024 * 1024,
  });
  if (task.error || task.status !== 0) throw Error("Unable to read Git blobs");
  let offset = 0;
  return entries.map(entry => {
    const boundary = task.stdout.indexOf(10, offset);
    assert(boundary >= offset);
    const [blob, kind, size] = task.stdout.toString("utf8", offset, boundary).split(" ");
    assert(blob === entry.blob && kind === "blob" && Number(size) === entry.size);
    const content = task.stdout.subarray(boundary + 1, boundary + 1 + entry.size);
    offset = boundary + entry.size + 2;
    return { ...entry, content };
  });
}

const sources = values.source.map(item => {
  const index = item.indexOf("=");
  assert(index > 0, "Use name=checkout");
  const name = item.slice(0, index), root = resolve(item.slice(index + 1));
  assert(/^[a-z][a-z0-9-]{0,39}$/.test(name));
  const revision = git(root, "rev-parse", "HEAD").toString().trim();
  const origin = git(root, "remote", "get-url", "origin").toString().trim();
  assert(/^https:\/\/github\.com\/[a-z0-9_.-]+\/[a-z0-9_.-]+$/i.test(origin), "Require a named public GitHub origin");
  const entries = eligible(git(root, "ls-tree", "-rlz", revision));
  return { name, root, revision, origin: origin.replace(/\.git$/, ""), entries };
});
assert.equal(new Set(sources.map(item => item.name)).size, sources.length);

function outline(source) {
  const headings = [];
  let fenceCharacter, fenceLength = 0;
  for (const [row, line] of source.split(/\r?\n/).entries()) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (marker) {
      if (!fenceLength) { fenceCharacter = marker[1][0]; fenceLength = marker[1].length; }
      else if (fenceCharacter === marker[1][0] && marker[1].length >= fenceLength && !marker[2].trim()) fenceLength = 0;
    } else if (!fenceLength) {
      const heading = /^ {0,3}(#{1,6})[ \t]+(.+?)\s*$/.exec(line);
      if (heading) headings.push({
        line: row + 1, level: heading[1].length, title: heading[2].replace(/\s+#+$/, "").slice(0, 240),
      });
    }
    if (headings.length === 100) break;
  }
  return headings;
}

function taskFor(entry, text, artifact, index) {
  const lines = text.split(/\r?\n/);
  const intro = index % 2 ? `Examine le fichier réel ${artifact}, disponible sous input.path.` :
    `Inspect the real repository file ${artifact}, supplied as input.path.`;
  if (/\.md$/i.test(artifact) && /^#{1,6} /m.test(text)) {
    const urls = [...new Set(Array.from(text.matchAll(/https?:\/\/[^\s<>"')\]}]+/gu), match => match[0].replace(/[.,;:!?]+$/, "").slice(0, 512)))].slice(0, 60);
    return { family: "documentation", input: { path: artifact },
      request: intro + " Return {headings,urls,totalLines}: Markdown ATX headings outside fences, unique HTTP(S) URLs and full line count. Read up to 600 lines.",
      expected: { headings: outline(text), urls, totalLines: lines.length } };
  }
  if (/\b(?:TODO|FIXME|HACK)\b/.test(text)) {
    const markers = [];
    for (const [lineIndex, line] of lines.entries()) {
      if (/\b(?:TODO|FIXME|HACK)\b/.test(line)) markers.push({ line: lineIndex + 1, text: line.trim().slice(0, 240) });
      if (markers.length === 80) break;
    }
    return { family: "maintenance", input: { path: artifact },
      request: intro + " Identify TODO, FIXME and HACK markers. Return exactly {totalLines,markers} from a source review, reading up to 600 lines.",
      expected: { totalLines: lines.length, markers } };
  }
  if (/\.json$/i.test(artifact)) {
    try {
      const parsed = JSON.parse(text);
      const numeric = Array.isArray(parsed) ? parsed.length >= 4 && parsed.length <= 500 && parsed.every(Number.isFinite) : false;
      if (numeric) {
        const ordered = parsed.toSorted((left, right) => left - right);
        return { family: "observed-json", input: { path: artifact },
          request: intro + " Parse the JSON numeric array and return only {count,min,max}.",
          expected: { count: ordered.length, min: ordered[0], max: ordered.at(-1) } };
      }
    } catch {}
  }
  if (index % 3 === 0 && lines.length > 12) {
    return { family: "source-navigation", input: { path: artifact },
      request: intro + " Read exactly 8 lines beginning at 5. Return {excerpt,totalLines}, with the full file line count.",
      expected: { excerpt: lines.slice(4, 12).join("\n"), totalLines: lines.length } };
  }
  if (index % 3 === 1) {
    return { family: "artifact-integrity", input: { path: artifact },
      request: intro + " Return only {bytes,sha256,totalLines} for provenance, using the original bytes and the full line count.",
      expected: { bytes: entry.content.length, sha256: sha256(entry.content), totalLines: lines.length } };
  }
  return { family: "text-accounting", input: { path: artifact },
    request: intro + " Read up to 600 lines and return {words,totalLines}. Count contiguous Unicode letter/number groups as words.",
    expected: { words: (text.match(/[\p{L}\p{N}]+/gu) ?? []).length, totalLines: lines.length } };
}

await mkdir(workspace, { recursive: true });
const chosen = [], seenContent = new Set(), iterations = sources.map(source => ({
  ...source, materialized: batch(source.root, source.entries.slice(0, count * 2)).values(),
}));
while (chosen.length < count) {
  let progressed = false;
  for (const source of iterations) {
    if (chosen.length >= count) break;
    for (const entry of source.materialized) {
      if (entry.content.includes(0) || entry.content.subarray(0, 3).equals(Buffer.from([239, 187, 191]))) continue;
      const digest = sha256(entry.content);
      if (seenContent.has(digest)) continue;
      let text;
      try { text = decoder.decode(entry.content); } catch { continue; }
      if (text.split(/\r?\n/).length > 600) continue;
      seenContent.add(digest);
      const artifact = source.name + "/" + entry.file;
      const destination = join(workspace, artifact);
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, entry.content, { flag: "wx" });
      const task = taskFor(entry, text, artifact, chosen.length);
      chosen.push({ id: "artifact-" + String(chosen.length + 1).padStart(4, "0"),
        provenance: { source: source.name, origin: source.origin, revision: source.revision, blob: entry.blob, path: entry.file, sha256: digest },
        ...task });
      progressed = true;
      break;
    }
  }
  assert(progressed, `Insufficient unique eligible blobs: ${chosen.length}/${count}`);
}
await writeFile(values.manifest, chosen.map(row => JSON.stringify(row)).join("\n") + "\n", { flag: "wx" });
console.log(JSON.stringify({ cases: chosen.length, uniqueContent: seenContent.size,
  sources: sources.map(({ name, revision, origin }) => ({ name, revision, origin, cases: chosen.filter(item => item.provenance.source === name).length })),
  families: Object.fromEntries([...new Set(chosen.map(item => item.family))].map(family => [family, chosen.filter(item => item.family === family).length])),
}));
