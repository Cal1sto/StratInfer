import { snapshotTools } from "./domain-contracts.mjs";

const operationHints = {
  "analysis.distribution": "fixed-point integers -> {count,min,max,median,atOrAbove}; inclusive threshold",
  "code.inventory": "{count,extensions} from file names",
  "code.todos": "TODO/FIXME/HACK source markers",
  "data.column": "field array; numeric uses strict numbers",
  "data.csv": "quoted header table -> {columns,rows}; separator allows comma, semicolon, tab",
  "data.filter": "exact JSON field equality -> rows",
  "data.frequency": "distinct scalar counts; no raw rows",
  "data.json": "parse raw JSON text",
  "data.project": "select fields -> rows",
  "docs.outline": "ATX Markdown headings outside fences -> array",
  "docs.references": "up to 60 distinct HTTP(S) URLs; no fetch",
  "files.excerpt": "exact UTF-8 line window -> {excerpt,totalLines}",
  "files.fingerprint": "small artifact raw bytes -> {bytes,sha256}",
  "files.list": "bounded optional suffix -> {files,truncated}",
  "files.measure_text": "Unicode words in first lines -> {words:integer,totalLines:integer}",
  "files.provenance": "one original UTF-8 snapshot -> {bytes,sha256,totalLines}",
  "files.read": "UTF-8 window -> {start,totalLines,text}",
  "files.read_json": "bounded UTF-8 JSON file -> decoded value; direct fields, no text wrapper",
  "files.search": "bounded literal UTF-8 search -> {hits,truncated,skipped}",
  "integrity.sha256": "SHA-256 of UTF-8 text",
  "logic.all": "all Boolean conditions true",
  "logic.any": "any Boolean condition true",
  "logic.compare": "exact JSON equality or finite numeric order -> boolean",
  "logic.not": "invert Boolean",
  "math.compute": "bounded explicit arithmetic; no expression execution",
  "math.convert": "length, mass, time, decimal/binary storage conversion",
  "math.scaled_ratio": "numerator*scale/positive denominator -> {value:string}; fixed places, nearest ties away from zero",
  "media.inspect": "PNG dimensions or PCM/float WAV metadata (seconds); no decoding",
  "os.debian_metadata": "one offline Debian control paragraph -> {package,version,architecture,installedKiB,depends,preDepends}",
  "planning.frontier": "dependency-ready tasks -> {ready,layers,remaining}; sorted remaining layers",
  "planning.frontier_review": "planning.frontier + needsReview when remaining > reviewAbove",
  "planning.order": "max 256 tasks -> {layers}; dependency-ready",
  "quality.binary": "binary classification metrics from expected/predicted labels",
  "quality.equal": "exact JSON structural equality",
  "quality.require": "stop unless condition holds",
  "research.shortlist": "{id,year,doi} records; year>=fromYear, optional DOI requirement; newest then ID, limit IDs -> {ids,eligible}",
  "security.remediation_queue": "defensive recorded patch deadlines through ISO asOf date inclusive -> {dueIds,knownRansomwareDue,pending}",
  "stats.describe": "{count,min,max,mean,median,standardDeviation}; population deviation",
  "text.compare": "first differing line",
  "text.lines": "line range -> text only",
  "text.measure": "{bytes,lines,words}; UTF-8 bytes",
  "text.replace": "literal replacement in memory; no file changes",
  "time.delta": "seconds between two ISO UTC timestamps",
  "time.wait": "bounded cancellable delay",
};

const recipeHints = {
  "repo.inventory": "bounded path -> {counts:{count,extensions},partial}",
  "repo.triage": "literal source search -> {hits,truncated,skipped}; no whole files",
  "source.review": "first 600 lines; TODO/FIXME/HACK -> {totalLines,markers}",
  "source.window": "files.excerpt -> {excerpt,totalLines}; totalLines is whole file",
  "source.word_count": "files.measure_text -> {words:integer,totalLines:integer}; first N lines, no excerpt",
  "artifact.provenance": "files.provenance -> {bytes,sha256,totalLines}; one original file",
  "docs.review": "first 600 lines -> {headings,urls,totalLines}",
  "docs.references": "URL array from raw text, not path",
  "csv.summary": "local CSV column statistics",
  "csv.frequency": "local CSV categorical counts",
  "media.inspect": "PNG or PCM/float WAV metadata object",
  "media.duration": "PCM/float WAV -> seconds number only",
  "tasks.order": "planning.order; dependency-ready batches",
  "eval.binary": "quality.binary; labels not returned",
  "quality.verify": "match known SHA-256; stop if different",
};

function operationInstruction(id, description) {
  if (!Object.hasOwn(snapshotTools, id)) return operationHints[id] ?? description;
  const { op, source, assertions } = snapshotTools[id];
  return (source === "text" ? "UTF-8 control file -> " : "snapshot -> ") + op +
    (assertions?.includes("scale") ? "; scale asserts stored operand, never infer from places" : "");
}

function recipeInstruction(runtime, id, description) {
  if (Object.hasOwn(recipeHints, id)) return recipeHints[id];
  const steps = runtime.recipePlan(id).steps;
  if (steps.length === 1 && Object.hasOwn(snapshotTools, steps[0].op)) {
    return steps[0].op + (snapshotTools[steps[0].op].assertions?.includes("scale") ? "; scale asserts stored operand, not precision" : "");
  }
  return description;
}

export function compactCatalog(runtime) {
  const catalog = runtime.catalog({ detail: true }).map(({ id, description, args }) =>
    id + "(" + Object.entries(args).map(([field, rule]) => field + (rule.optional ? "?" : "") + ":" +
      (rule.enum?.join("|") ?? rule.type)).join(",") + ") " + operationInstruction(id, description)).join("\n");
  const recipes = runtime.recipes().map(({ id, inputs, defaults, optional = [], description }) =>
    id + "(" + [...inputs, ...Object.entries(defaults ?? {}).map(([field, value]) => field + "?=" + value),
      ...optional.map(field => field + "?")].join(",") + ") " + recipeInstruction(runtime, id, description)).join("\n");
  return { catalog, recipes,
    rules: "Snapshot operations read local JSON unless marked UTF-8 control. They use the linked operation's fields and result. Omit optional controls to keep stored policy; override only when the request explicitly changes it. Recipe links inherit the operation's types, result and policy." };
}
