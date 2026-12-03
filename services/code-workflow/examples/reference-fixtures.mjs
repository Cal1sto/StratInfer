import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

const guide = "# Field notes\n\n## Method\nSee https://example.com/field-notes.\nTODO: check the sample size.\n";
const hash = text => createHash("sha256").update(text).digest("hex");
const guideSha256 = hash(guide);
const tasks = [{ id: "spec", dependsOn: [] }, { id: "build", dependsOn: ["spec"] }, { id: "review", dependsOn: ["build"] }];
const frontier = { tasks, completed: ["spec"] };
const screening = { records: [{ id: "A", year: 2026, doi: "10.0/a" }, { id: "B", year: 2025, doi: "" }], fromYear: 2025, limit: 5, doiOnly: true };
const distribution = { values: [4, 8, 12, 16], threshold: 8 };
const ratio = { numerator: 7, denominator: 8, scale: 100, places: 1 };
const binary = { expected: [true, false, true], predicted: [true, false, false] };
const packageText = "Package: sample\nVersion: 1.2\nArchitecture: amd64\nInstalled-Size: 64\nDepends: base,\n helper\n";
const alternate = packageText.replace("amd64", "arm64").replace("64\nDepends", "80\nDepends");
const remediation = { records: [{ id: "CVE-2099-1000", dueDate: "2099-01-03", ransomware: "Known" },
  { id: "CVE-2099-2000", dueDate: "2099-01-06", ransomware: "Unknown" }], asOf: "2099-01-04" };
const csv = "item,score\nblue,4\nblue,8\nred,12\n";

export const fixtureInputs = {
  "README.md": guide, "scratch.txt": "approved draft\n", "notes.json": { count: 2, tags: ["sample"] },
  "cover.png": { format: "PNG", width: 1, height: 1 }, "sample.wav": { format: "PCM WAV", seconds: 1 },
  "packages.json": { primary: packageText, comparison: alternate }, "primary.control": packageText,
  "tasks.json": frontier, "review.json": { ...frontier, reviewAbove: 1 },
  "studies.json": screening, "measurements.json": distribution, "budget.json": ratio, "deadlines.json": remediation,
};

export async function writeFixtures(directory) {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf5sAAAAASUVORK5CYII=", "base64");
  const wav = Buffer.alloc(44 + 16_000);
  wav.write("RIFF", 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16_000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write("data", 36); wav.writeUInt32LE(16_000, 40);
  const media = { "cover.png": png, "sample.wav": wav };
  await Promise.all(Object.entries(fixtureInputs).map(([name, sample]) =>
    writeFile(join(directory, name), media[name] ?? (typeof sample === "string" ? sample : JSON.stringify(sample)))));
}

export const operationArgs = {
  "analysis.distribution": distribution,
  "analysis.distribution_file": { path: "measurements.json", threshold: 12 },
  "code.inventory": { files: ["README.md", "notes.json", "main.js"] },
  "code.todos": { text: guide },
  "data.column": { rows: [{ score: "4" }, { score: "8" }], field: "score", numeric: true },
  "data.csv": { text: csv },
  "data.filter": { rows: [{ item: "blue" }, { item: "red" }], field: "item", equals: "blue" },
  "data.frequency": { values: ["blue", "blue", "red"] },
  "data.json": { text: '{"count":2}' },
  "data.project": { rows: [{ name: "test", score: 8 }], fields: ["score"] },
  "docs.outline": { text: guide },
  "docs.references": { text: guide },
  "files.excerpt": { path: "README.md", start: 3, lines: 2 },
  "files.fingerprint": { path: "README.md" },
  "files.list": { path: ".", suffix: ".md" },
  "files.measure_text": { path: "README.md", lines: 3 },
  "files.provenance": { path: "README.md" },
  "files.read": { path: "README.md", start: 1, lines: 4 },
  "files.read_json": { path: "notes.json" },
  "files.search": { path: ".", suffix: ".md", query: "sample" },
  "files.write_text": { path: "scratch.txt", text: "approved revision\n", expectedSha256: hash("approved draft\n") },
  "integrity.sha256": { text: guide },
  "logic.all": { values: [true, false] },
  "logic.any": { values: [false, true] },
  "logic.compare": { left: 8, right: 12, operator: "lt" },
  "logic.not": { value: false },
  "math.compute": { left: 7, right: 8, operator: "add" },
  "math.convert": { value: 2, from: "min", to: "s" },
  "math.scaled_ratio": ratio,
  "math.scaled_ratio_file": { path: "budget.json", scale: 100, places: 2 },
  "media.inspect": { path: "cover.png" },
  "os.debian_metadata": { text: packageText },
  "os.debian_metadata_file": { path: "primary.control" },
  "planning.frontier": frontier,
  "planning.frontier_file": { path: "tasks.json" },
  "planning.frontier_review": { ...frontier, reviewAbove: 1 },
  "planning.frontier_review_file": { path: "review.json", reviewAbove: 2 },
  "planning.order": { tasks },
  "quality.binary": binary,
  "quality.equal": { left: { score: 8 }, right: { score: 8 } },
  "quality.require": { condition: true, message: "Expected the checks to pass" },
  "research.shortlist": screening,
  "research.shortlist_file": { path: "studies.json", doiOnly: false },
  "security.remediation_file": { path: "deadlines.json" },
  "security.remediation_queue": remediation,
  "stats.describe": { values: [4, 8, 12] },
  "text.compare": { left: "draft\nold", right: "draft\nnew" },
  "text.lines": { text: "draft\nmethod\nresults", start: 2, count: 2 },
  "text.measure": { text: guide },
  "text.replace": { text: "version draft", find: "draft", replacement: "final" },
  "time.delta": { start: "2030-01-01T08:00:00Z", end: "2030-01-01T08:00:01.500Z" },
  "time.wait": { milliseconds: 0 },
};

export const recipeInputs = {
  "agent.prepare": { path: "tasks.json" },
  "agent.prepare_and_gate": { path: "review.json", reviewAbove: 2 },
  "analysis.summarize_file": { path: "measurements.json" },
  "artifact.provenance": { path: "README.md" },
  "csv.frequency": { text: csv, field: "item" },
  "csv.summary": { text: csv, field: "score" },
  "docs.references": { text: guide },
  "docs.review": { path: "README.md" },
  "eval.binary": binary,
  "math.ratio_file": { path: "budget.json", places: 2 },
  "media.duration": { path: "sample.wav" },
  "media.inspect": { path: "cover.png" },
  "os.inspect_package": { path: "primary.control" },
  "quality.verify": { path: "README.md", sha256: guideSha256 },
  "repo.inventory": { path: "." },
  "repo.triage": { path: ".", query: "sample size" },
  "research.screen_file": { path: "studies.json", doiOnly: false },
  "security.review_deadlines": { path: "deadlines.json" },
  "source.review": { path: "README.md" },
  "source.window": { path: "README.md", start: 3, lines: 2 },
  "source.word_count": { path: "README.md", lines: 3 },
  "tasks.order": { tasks },
};

const ref = path => ({ $ref: path });
const step = (id, op, args, controls = {}) => ({ id, op, args, ...controls });
const request = (input, steps, result) => ({ action: "run", input, plan: { version: 1, steps, return: result } });

export const workflows = [
  {
    id: "agent.handoff", domain: "agent", description: "Prepare a dependency-ready handoff; report whether it is safe to dispatch without review. Do not start any agent.",
    request: request({ path: "review.json", reviewAbove: 2 }, [
      step("frontier", "planning.frontier_review_file", { path: ref("input.path"), reviewAbove: ref("input.reviewAbove") }),
      step("ready", "logic.not", { value: ref("frontier.needsReview") }),
      step("has_work", "logic.compare", { left: ref("frontier.remaining"), right: 0, operator: "gt" }),
      step("handoff", "logic.all", { values: [ref("ready"), ref("has_work")] }),
    ], { ready: ref("frontier.ready"), remaining: ref("frontier.remaining"), allowHandoff: ref("handoff") }),
    expected: { ready: ["build"], remaining: 2, allowHandoff: true },
  },
  {
    id: "research.screen_policies", domain: "research", description: "Read a local export once and compare strict DOI and relaxed screening on the same records.",
    request: request({ path: "studies.json" }, [
      step("data", "files.read_json", { path: ref("input.path") }),
      step("strict", "research.shortlist", { records: ref("data.records"), fromYear: ref("data.fromYear"), limit: ref("data.limit"), doiOnly: true }),
      step("relaxed", "research.shortlist", { records: ref("data.records"), fromYear: ref("data.fromYear"), limit: ref("data.limit"), doiOnly: false }),
    ], { strictIds: ref("strict.ids"), strictCount: ref("strict.eligible"), relaxedCount: ref("relaxed.eligible") }),
    expected: { strictIds: ["A"], strictCount: 1, relaxedCount: 2 },
  },
  {
    id: "analysis.compare_thresholds", domain: "analysis", description: "Parse a snapshot once and compare two thresholds over the same integer observations.",
    request: request({ path: "measurements.json", upper: 12 }, [
      step("data", "files.read_json", { path: ref("input.path") }),
      step("base", "analysis.distribution", { values: ref("data.values"), threshold: ref("data.threshold") }),
      step("upper", "analysis.distribution", { values: ref("data.values"), threshold: ref("input.upper") }),
    ], { count: ref("base.count"), median: ref("base.median"), atBase: ref("base.atOrAbove"), atUpper: ref("upper.atOrAbove") }),
    expected: { count: 4, median: 10, atBase: 3, atUpper: 2 },
  },
  {
    id: "calculation.verify_ratio", domain: "calculation", description: "Calculate fixed-decimal percent with an asserted source scale, and compare the exact formatted result.",
    request: request({ path: "budget.json", scale: 100, places: 2, expected: "87.50" }, [
      step("ratio", "math.scaled_ratio_file", { path: ref("input.path"), scale: ref("input.scale"), places: ref("input.places") }),
      step("matches", "quality.equal", { left: ref("ratio.value"), right: ref("input.expected") }),
    ], { value: ref("ratio.value"), matches: ref("matches") }),
    expected: { value: "87.50", matches: true },
  },
  {
    id: "os.compare_packages", domain: "os", description: "Compare two local Debian control records without installing packages or executing shell commands.",
    request: request({ path: "packages.json" }, [
      step("data", "files.read_json", { path: ref("input.path") }),
      step("primary", "os.debian_metadata", { text: ref("data.primary") }),
      step("comparison", "os.debian_metadata", { text: ref("data.comparison") }),
      step("delta", "math.compute", { left: ref("comparison.installedKiB"), right: ref("primary.installedKiB"), operator: "subtract" }),
    ], { primaryArch: ref("primary.architecture"), comparisonArch: ref("comparison.architecture"), deltaKiB: ref("delta") }),
    expected: { primaryArch: "amd64", comparisonArch: "arm64", deltaKiB: 16 },
  },
  {
    id: "security.deadline_gate", domain: "security", description: "Flag an existing patch queue for review; skip the report if no record marked Known is due.",
    request: request({ path: "deadlines.json" }, [
      step("queue", "security.remediation_file", { path: ref("input.path") }),
      step("escalate", "logic.compare", { left: ref("queue.knownRansomwareDue"), right: 0, operator: "gt" }),
      step("report", "data.frequency", { values: ref("queue.dueIds") }, { when: ref("escalate") }),
    ], { escalate: ref("escalate"), pending: ref("queue.pending"), report: ref("report") }),
    expected: { escalate: true, pending: 1, report: [{ value: "CVE-2099-1000", count: 1 }] },
  },
  {
    id: "coding.inspect_verified_source", domain: "coding", description: "Gate a source review on the approved SHA-256. Use a fixed workspace snapshot so the checked file cannot change before the line-window read.",
    request: request({ path: "README.md", sha256: guideSha256 }, [
      step("artifact", "files.provenance", { path: ref("input.path") }),
      step("matches", "quality.equal", { left: ref("artifact.sha256"), right: ref("input.sha256") }),
      step("gate", "quality.require", { condition: ref("matches"), message: "Approved source digest did not match" }),
      step("file", "files.read", { path: ref("input.path"), lines: 100 }, { when: ref("gate") }),
      step("markers", "code.todos", { text: ref("file.text") }),
    ], { sha256: ref("artifact.sha256"), totalLines: ref("artifact.totalLines"), markers: ref("markers") }),
    expected: { sha256: guideSha256, totalLines: 6, markers: [{ line: 5, text: "TODO: check the sample size." }] },
  },
];
