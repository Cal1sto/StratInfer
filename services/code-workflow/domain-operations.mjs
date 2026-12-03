import { operation } from "./runtime.mjs";

const text = max => ({ type: "string", max });
const list = max => ({ type: "array", max });
const integer = (min, max) => ({ type: "number", integer: true, min, max });
const compare = (left, right) => left === right ? 0 : left < right ? -1 : 1;
const fail = message => { throw Error(message); };
const record = value => value && typeof value === "object" && !Array.isArray(value);
const nonempty = value => typeof value === "string" && value.length > 0;

function frontier(tasks, completed) {
  const dependencies = new Map();
  for (const task of tasks) {
    if (!record(task) || typeof task.id !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_.+-]{0,95}$/.test(task.id) || dependencies.has(task.id) ||
        !Array.isArray(task.dependsOn) || task.dependsOn.length > 128 || task.dependsOn.some(item => typeof item !== "string")) fail("Invalid task dependency record");
    dependencies.set(task.id, new Set(task.dependsOn));
  }
  const done = new Set(completed);
  if (done.size !== completed.length || completed.some(id => !dependencies.has(id))) fail("Unknown or duplicate completed task");
  const successors = new Map([...dependencies.keys()].map(id => [id, []]));
  for (const [id, required] of dependencies) for (const parent of required) {
    if (!successors.has(parent)) fail("Dependency is outside the supplied graph");
    if (done.has(id) && !done.has(parent)) fail("Completed task has an incomplete dependency");
    successors.get(parent).push(id);
  }
  const ready = [...dependencies].filter(([id, required]) => !done.has(id) && [...required].every(parent => done.has(parent))).map(([id]) => id).sort(compare);
  const remaining = new Map([...dependencies].filter(([id]) => !done.has(id)).map(([id, required]) => [id, [...required].filter(parent => !done.has(parent)).length]));
  const layers = [];
  let layer = ready;
  while (layer.length) {
    layers.push(layer);
    const next = [];
    for (const id of layer) {
      remaining.delete(id);
      for (const child of successors.get(id)) if (remaining.has(child)) {
        const count = remaining.get(child) - 1;
        remaining.set(child, count);
        if (!count) next.push(child);
      }
    }
    layer = next.sort(compare);
  }
  if (remaining.size) fail("Dependency graph contains a cycle");
  return { ready, layers, remaining: dependencies.size - done.size };
}

function debianMetadata(source) {
  const fields = new Map();
  let active, ended = false;
  for (const line of source.split(/\r?\n/)) {
    if (!line.trim()) { if (active) ended = true; continue; }
    if (line.startsWith("#")) continue;
    if (ended) fail("Expected one Debian control paragraph");
    if (/^[ \t]/.test(line)) {
      if (!active) fail("Unexpected folded field");
      fields.set(active, fields.get(active) + " " + line.trim());
      continue;
    }
    const field = /^([a-zA-Z0-9-]+):[ \t]*(.*)$/.exec(line);
    if (!field || fields.has(field[1].toLowerCase())) fail("Malformed or duplicate Debian control field");
    active = field[1].toLowerCase();
    fields.set(active, field[2].trim());
  }
  const pkg = fields.get("package"), version = fields.get("version"), architecture = fields.get("architecture"), size = fields.get("installed-size");
  if (!pkg || !/^[a-z0-9][a-z0-9+.-]{1,94}$/.test(pkg) || !nonempty(version) || !nonempty(architecture) ||
      !size || !/^\d+$/.test(size) || !Number.isSafeInteger(Number(size))) fail("Required package metadata is invalid");
  return { package: pkg, version, architecture, installedKiB: Number(size),
    depends: fields.get("depends") ?? "", preDepends: fields.get("pre-depends") ?? "" };
}

function date(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail("Expected ISO calendar date");
  const time = new Date(value);
  if (!Number.isFinite(time.valueOf()) || time.toISOString().slice(0, 10) !== value) fail("Invalid calendar date");
  return value;
}

function ratio(numerator, denominator, scale, places) {
  if (!denominator) fail("Division by zero");
  const signed = BigInt(numerator) * BigInt(scale);
  const positive = signed < 0n ? -signed : signed;
  const divisor = BigInt(denominator), power = 10n ** BigInt(places);
  const shifted = positive * power;
  const magnitude = shifted / divisor + (shifted % divisor * 2n >= divisor ? 1n : 0n);
  const digits = magnitude.toString().padStart(places + 1, "0");
  const sign = signed < 0n && magnitude ? "-" : "";
  return sign + (places ? digits.slice(0, -places) + "." + digits.slice(-places) : digits);
}

export const domainOperations = [
  operation("planning.frontier", "Find dependency-ready tasks and sorted remaining layers from a task graph plus completed task IDs", { tasks: list(128), completed: list(128) },
    ({ tasks, completed }) => frontier(tasks, completed)),
  operation("planning.frontier_review", "Return the dependency frontier, sorted layers, remaining count and needsReview when remaining exceeds reviewAbove", {
    tasks: list(128), completed: list(128), reviewAbove: integer(0, 128),
  }, ({ tasks, completed, reviewAbove }) => {
    const result = frontier(tasks, completed);
    return { ...result, needsReview: result.remaining > reviewAbove };
  }),
  operation("research.shortlist", "Select article IDs from bibliographic records {id,year,doi}: keep year >= fromYear and optional DOI requirement, sort newest then ID, apply limit", {
    records: list(128), fromYear: integer(1500, 2200), limit: integer(1, 64), doiOnly: { type: "boolean" },
  }, ({ records, fromYear, limit, doiOnly }) => {
    const ids = new Set();
    for (const item of records) {
      if (!record(item) || !nonempty(item.id) || item.id.length > 96 || ids.has(item.id) || !Number.isInteger(item.year) ||
          item.year < 1500 || item.year > 2200 || typeof item.doi !== "string" || item.doi.length > 256) fail("Invalid or duplicate bibliographic record");
      ids.add(item.id);
    }
    const matches = records.filter(item => item.year >= fromYear && (!doiOnly || item.doi.length > 0));
    const ranked = matches.toSorted((left, right) => right.year - left.year || compare(left.id, right.id));
    return { ids: ranked.slice(0, limit).map(item => item.id), eligible: ranked.length };
  }),
  operation("analysis.distribution", "Summarize fixed-point integer observations with count, min, max, median and number at or above threshold", {
    values: list(512), threshold: integer(-1_000_000_000, 1_000_000_000),
  }, ({ values, threshold }) => {
    if (!values.length || values.some(item => !Number.isSafeInteger(item) || Math.abs(item) > 1_000_000_000)) fail("Expected nonempty bounded integer observations");
    const sorted = values.toSorted((left, right) => left - right), half = Math.floor(sorted.length / 2);
    return { count: sorted.length, min: sorted[0], max: sorted.at(-1),
      median: sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2,
      atOrAbove: sorted.filter(item => item >= threshold).length };
  }),
  operation("math.scaled_ratio", "Return {value} as fixed decimal string for numerator times scale divided by positive denominator, nearest ties away from zero", {
    numerator: integer(-Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER), denominator: integer(1, Number.MAX_SAFE_INTEGER),
    scale: integer(1, 1_000_000), places: integer(0, 8),
  }, ({ numerator, denominator, scale, places }) => ({ value: ratio(numerator, denominator, scale, places) })),
  operation("os.debian_metadata", "Inspect one Debian package control paragraph offline, returning package, version, architecture, installedKiB, depends and preDepends", { text: text(16_384) },
    ({ text: source }) => debianMetadata(source)),
  operation("security.remediation_queue", "Order recorded patch deadlines as of an ISO date; include records due on that day; read-only defensive triage", {
    records: list(128), asOf: text(10),
  }, ({ records, asOf }) => {
    date(asOf);
    const checked = new Set();
    for (const item of records) {
      if (!record(item) || typeof item.id !== "string" || !/^CVE-\d{4}-\d{4,12}$/.test(item.id) || checked.has(item.id) ||
          !["Known", "Unknown"].includes(item.ransomware)) fail("Invalid or duplicate remediation record");
      date(item.dueDate);
      checked.add(item.id);
    }
    const due = records.filter(item => item.dueDate <= asOf).toSorted((left, right) =>
      compare(left.dueDate, right.dueDate) || compare(left.id, right.id));
    return { dueIds: due.map(item => item.id), knownRansomwareDue: due.filter(item => item.ransomware === "Known").length, pending: records.length - due.length };
  }),
];
