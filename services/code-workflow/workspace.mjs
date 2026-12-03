import { open, lstat, opendir, realpath, rename, unlink } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { operation, validateArgs, WorkflowError } from "./runtime.mjs";
import { snapshotTools } from "./domain-contracts.mjs";
import { domainOperations } from "./domain-operations.mjs";
import { countWords, sliceScalars } from "./unicode.mjs";

const maxRead = 128 * 1024;
const maxEntries = 4096;
const excluded = /^(?:[.]|node_modules$|__pycache__$|credentials(?:[.]|$)|secrets?(?:[.]|$)|id_(?:rsa|dsa|ecdsa|ed25519)(?:[.]|$))|[.](?:pem|key|pfx|p12|dpapi)$/i;
const pathArg = { type: "string", max: 512 };
const count = (max, min = 1) => ({ type: "number", integer: true, min, max, optional: true });
const sha256 = buffer => createHash("sha256").update(buffer).digest("hex");

function within(root, target) {
  const subpath = relative(root, target);
  return !isAbsolute(subpath) && subpath !== ".." && !subpath.startsWith(".." + sep);
}

function safePart(part) {
  return !!part && !/[<>:"|?*\x00-\x1f]/.test(part) && !/[ .]$/.test(part) &&
    !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:[.]|$)/i.test(part) && !excluded.test(part);
}

async function location(workspace, requested) {
  if (typeof workspace !== "string" || !workspace) throw Error("No workspace configured");
  const root = await realpath(resolve(workspace));
  const parts = requested === "." ? [] : requested.split(/[\\/]/);
  if (!parts.every(safePart)) throw Error("Path is not an allowed workspace-relative path");
  let current = root;
  for (const part of parts) {
    current = join(current, part);
    if ((await lstat(current)).isSymbolicLink()) throw Error("Symbolic links and junctions are not allowed");
  }
  const absolute = await realpath(current);
  if (!within(root, absolute)) throw Error("Path escapes the workspace");
  return { root, absolute };
}

export async function readPrefix(workspace, path, maximum, signal, prefixOnly = false) {
  const { absolute } = await location(workspace, path);
  signal.throwIfAborted();
  if (!(await lstat(absolute)).isFile()) throw Error("Expected a regular workspace file");
  const handle = await open(absolute, "r");
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw Error("Expected a regular workspace file");
    if (!prefixOnly && info.size > maximum) throw Error(`File exceeds ${maximum} bytes`);
    const buffer = Buffer.alloc(prefixOnly ? maximum : maximum + 1);
    let offset = 0;
    while (offset < buffer.length) {
      signal.throwIfAborted();
      const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (!prefixOnly && offset > maximum) throw Error(`File exceeds ${maximum} bytes`);
    return { buffer: buffer.subarray(0, offset), size: info.size, mode: info.mode };
  } finally {
    await handle.close();
  }
}

function decode(buffer) {
  if (buffer.includes(0)) throw Error("Expected UTF-8 text");
  return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
}

async function list(args, { workspace, signal }) {
  const { root, absolute } = await location(workspace, args.path ?? ".");
  const limit = args.limit ?? 100;
  const files = [];
  let visited = 0, truncated = false;
  const pending = [{ directory: absolute, depth: 0 }];
  while (pending.length && !truncated) {
    signal.throwIfAborted();
    const { directory, depth } = pending.pop();
    const entries = [];
    for await (const entry of await opendir(directory)) {
      signal.throwIfAborted();
      if (++visited > maxEntries) { truncated = true; break; }
      if (safePart(entry.name) && !entry.isSymbolicLink()) entries.push(entry);
    }
    entries.sort((left, right) => left.name < right.name ? 1 : left.name === right.name ? 0 : -1);
    for (const entry of entries) {
      const target = join(directory, entry.name);
      if (entry.isDirectory() && depth < (args.depth ?? 3)) pending.push({ directory: target, depth: depth + 1 });
      if (entry.isFile() && (!args.suffix || entry.name.endsWith(args.suffix))) {
        files.push(relative(root, target).split(sep).join("/"));
        if (files.length > limit) { truncated = true; break; }
      }
    }
  }
  files.sort();
  return { files: files.slice(0, limit), truncated };
}

async function readLines(path, context) {
  const { buffer } = await readPrefix(context.workspace, path, maxRead, context.signal);
  return decode(buffer).split(/\r?\n/);
}

async function readJson(path, context) {
  const { buffer } = await readPrefix(context.workspace, path, maxRead, context.signal);
  const data = JSON.parse(decode(buffer));
  context.signal.throwIfAborted();
  return data;
}

const snapshotOperations = Object.entries(snapshotTools).map(([id, profile]) => {
  const definition = domainOperations.find(entry => entry.id === profile.op);
  const args = { path: pathArg, ...Object.fromEntries(profile.controls.map(name => [name, { ...definition.args[name], optional: true }])) };
  const description = profile.source === "text" ? `Read one local UTF-8 control paragraph at path. ${definition.description}` :
    `Read a local JSON snapshot at path, then run ${profile.op} with its named fields. ${
      profile.controls.length ? "Omit optional controls to keep the policy from the file. Only override parameters explicitly changed in the request. " : ""}${
      profile.assertions?.length ? `${profile.assertions.join(", ")} may confirm the stored operand but cannot replace it. Decimal precision is not a scaling factor. ` : ""}${definition.description}`;
  return operation(id, description, args, async ({ path, ...overrides }, context) => {
    if (profile.source === "text") {
      const { buffer } = await readPrefix(context.workspace, path, definition.args.text.max, context.signal);
      const bound = { text: decode(buffer) };
      validateArgs(bound, definition.args);
      return definition.run(bound, context);
    }
    const data = await readJson(path, context);
    if (!data || typeof data !== "object" || Array.isArray(data)) throw Error("A snapshot tool requires a JSON object");
    for (const name of profile.assertions ?? []) if (Object.hasOwn(overrides, name) && !Object.is(overrides[name], data[name])) {
      throw new WorkflowError("POLICY_CONFLICT", `The supplied ${name} contradicts the file. Omit ${name} to use the stored value. For an explicit replacement, compose the primitive with separate operands.`);
    }
    const bound = Object.fromEntries(Object.keys(definition.args).flatMap(name => Object.hasOwn(overrides, name) ? [[name, overrides[name]]] :
      Object.hasOwn(data, name) ? [[name, data[name]]] : []));
    validateArgs(bound, definition.args);
    return definition.run(bound, context);
  });
});

export const workspaceOperations = [
  operation("files.list", "List bounded workspace files; optional suffix", { path: { ...pathArg, optional: true }, limit: count(400), depth: count(8, 0), suffix: { type: "string", max: 32, optional: true } }, list),
  operation("files.read", "Read a line window from a UTF-8 workspace file", { path: pathArg, start: count(200_000), lines: count(800) }, async ({ path, start = 1, lines = 120 }, context) => {
    const source = await readLines(path, context);
    return { start, totalLines: source.length, text: source.slice(start - 1, start - 1 + lines).join("\n") };
  }),
  operation("files.read_json", "Parse a bounded UTF-8 JSON workspace file and return the decoded value; its fields can be referenced directly",
    { path: pathArg }, ({ path }, context) => readJson(path, context)),
  ...snapshotOperations,
  operation("files.excerpt", "Extract an exact UTF-8 line window as excerpt and report the full file's totalLines", { path: pathArg, start: { ...count(200_000), optional: false }, lines: { ...count(800), optional: false } }, async ({ path, start, lines }, context) => {
    const source = await readLines(path, context);
    return { excerpt: source.slice(start - 1, start - 1 + lines).join("\n"), totalLines: source.length };
  }),
  operation("files.measure_text", "Count contiguous Unicode letter/number groups as words; optional first N lines, totalLines always counts the full file", { path: pathArg, lines: count(800) }, async ({ path, lines }, context) => {
    const source = await readLines(path, context);
    return { words: countWords(source.slice(0, lines ?? source.length).join("\n")), totalLines: source.length };
  }),
  operation("files.search", "Search literal text in bounded UTF-8 workspace files", { path: { ...pathArg, optional: true }, query: { type: "string", max: 256 }, suffix: { type: "string", max: 32, optional: true }, limit: count(100) }, async ({ query, limit = 20, ...args }, context) => {
    if (!query || /[\r\n]/.test(query)) throw Error("Search requires a nonempty single-line literal");
    const { files, truncated } = await list({ ...args, limit: 120 }, context);
    const hits = [];
    let skipped = 0;
    for (const path of files) {
      context.signal.throwIfAborted();
      let lines;
      try {
        lines = decode((await readPrefix(context.workspace, path, maxRead, context.signal)).buffer).split(/\r?\n/);
      } catch {
        context.signal.throwIfAborted();
        skipped++;
        continue;
      }
      for (const [index, line] of lines.entries()) {
        const at = line.indexOf(query);
        if (at < 0) continue;
        if (hits.length >= limit) return { hits, truncated: true, skipped };
        hits.push({ path, line: index + 1, column: at + 1, snippet: sliceScalars(line, Math.max(0, at - 48), at + 256) });
      }
    }
    return { hits, truncated, skipped };
  }),
  operation("files.fingerprint", "SHA-256 and size of a small workspace artifact", { path: pathArg }, async ({ path }, context) => {
    const { buffer, size } = await readPrefix(context.workspace, path, maxRead, context.signal);
    return { bytes: size, sha256: sha256(buffer) };
  }),
  operation("files.provenance", "Original byte count, SHA-256 and full line count of the same UTF-8 file snapshot", { path: pathArg }, async ({ path }, context) => {
    const { buffer } = await readPrefix(context.workspace, path, maxRead, context.signal);
    return { bytes: buffer.length, sha256: sha256(buffer), totalLines: decode(buffer).split(/\r?\n/).length };
  }),
  operation("media.inspect", "Read PNG dimensions or a WAV format/data header without decoding", { path: pathArg }, async ({ path }, context) => {
    const { buffer, size } = await readPrefix(context.workspace, path, 64 * 1024, context.signal, true);
    if (buffer.length >= 33 && buffer.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) && buffer.readUInt32BE(8) === 13 && buffer.toString("ascii", 12, 16) === "IHDR") {
      const width = buffer.readUInt32BE(16), height = buffer.readUInt32BE(20);
      if (width && height) return { format: "png", width, height, bits: buffer[24], bytes: size };
    }
    if (buffer.length >= 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WAVE") {
      let header, dataBytes;
      for (let offset = 12; offset + 8 <= buffer.length;) {
        const chunk = buffer.toString("ascii", offset, offset + 4), length = buffer.readUInt32LE(offset + 4);
        const payload = offset + 8;
        if (payload + length > size) break;
        if (chunk === "fmt " && length >= 16 && payload + 16 <= buffer.length) header = {
          encoding: buffer.readUInt16LE(payload), channels: buffer.readUInt16LE(payload + 2), sampleRate: buffer.readUInt32LE(payload + 4),
          byteRate: buffer.readUInt32LE(payload + 8), bits: buffer.readUInt16LE(payload + 14),
        };
        if (chunk === "data") dataBytes = length;
        if (header?.byteRate && [1, 3].includes(header.encoding) && dataBytes !== undefined) {
          return { format: "wav", ...header, seconds: dataBytes / header.byteRate, bytes: size };
        }
        offset = payload + length + length % 2;
      }
    }
    throw Error("Unsupported format or incomplete PNG/WAV header");
  }),
];

export const workspaceWriteOperation = operation(
  "files.write_text", "Replace an existing text file only if its expected SHA-256 matches",
  { path: pathArg, text: { type: "string", max: maxRead }, expectedSha256: { type: "string", max: 64 } },
  async ({ path, text, expectedSha256 }, { workspace, signal }) => {
    if (!/^[a-f0-9]{64}$/.test(expectedSha256) || text.includes("\0") || Buffer.byteLength(text) > maxRead) throw Error("Invalid digest or UTF-8 text limit exceeded");
    const { absolute } = await location(workspace, path);
    const original = await readPrefix(workspace, path, maxRead, signal);
    decode(original.buffer);
    if (sha256(original.buffer) !== expectedSha256) throw Error("Workspace file changed; fingerprint it again");
    const content = Buffer.from(text);
    const digest = sha256(content);
    if (digest === expectedSha256) return { changed: false, sha256: digest, bytes: content.length };
    const temporary = join(dirname(absolute), ".stratinfer-write-" + randomUUID());
    const handle = await open(temporary, "wx", original.mode & 0o777);
    let committed = false;
    try {
      try {
        await handle.writeFile(content);
        await handle.sync();
      } finally { await handle.close(); }
      const current = await location(workspace, path);
      if (current.absolute !== absolute || sha256((await readPrefix(workspace, path, maxRead, signal)).buffer) !== expectedSha256) throw Error("Workspace file changed before replacement");
      signal.throwIfAborted();
      await rename(temporary, absolute);
      committed = true;
      return { changed: true, sha256: digest, bytes: content.length };
    } finally {
      if (!committed) await unlink(temporary).catch(() => {});
    }
  },
);
