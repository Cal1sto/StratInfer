import { WorkflowError } from "./runtime.mjs";
import { isWellFormedJsonText } from "./unicode.mjs";

const maximumBytes = 16_384;
const plain = value => value !== null && typeof value === "object" && !Array.isArray(value);
const forbidden = new Set(["__proto__", "prototype", "constructor"]);
const invalid = message => new WorkflowError("INVALID_MODEL_COMMAND", message);

function uniqueJson(source) {
  let parsed;
  try { parsed = JSON.parse(source); }
  catch { throw invalid("Return one complete JSON object or one standalone native tool call"); }
  const tokens = source.match(/"(?:\\[\s\S]|[^"\\])*"|[{}\[\]:,]|[^{}\[\]:"\s]+/g) ?? [];
  let index = 0;
  function walk(depth) {
    if (depth > 32) throw invalid("Command nesting exceeds the limit");
    const symbol = tokens[index++];
    if (symbol === "{") {
      const keys = new Set();
      while (tokens[index] !== "}") {
        const name = JSON.parse(tokens[index++]);
        if (keys.has(name) || forbidden.has(name)) throw invalid("Duplicate or reserved command field");
        keys.add(name);
        index++;
        walk(depth + 1);
        if (tokens[index] === ",") index++;
      }
      index++;
    } else if (symbol === "[") {
      while (tokens[index] !== "]") {
        walk(depth + 1);
        if (tokens[index] === ",") index++;
      }
      index++;
    }
  }
  walk(0);
  if (!isWellFormedJsonText(parsed)) throw invalid("Command contains invalid Unicode");
  return parsed;
}

function knownTool(catalog, id) {
  const operation = catalog.find(entry => entry.id === id);
  if (!operation || id === "files.write_text" || id.startsWith("mcp.")) throw invalid("Native tool is not in the read-only local catalog");
  return operation;
}

function validateNative(id, args, catalog) {
  const tool = knownTool(catalog, id);
  if (!plain(args) || Object.keys(args).some(name => !Object.hasOwn(tool.args, name))) throw invalid("Native tool arguments contain unknown fields");
  return { tool: id, args };
}

function nativeBody(source, catalog) {
  const envelope = /^<tool_call>\s*([\s\S]*?)\s*<\/tool_call>$/.exec(source);
  if (!envelope || /<\/?tool_call>/u.test(envelope[1])) throw invalid("Expected exactly one standalone native tool call");
  const body = envelope[1];
  if (body.startsWith("{")) {
    const value = uniqueJson(body);
    if (!plain(value) || Object.keys(value).length !== 2 || !Object.hasOwn(value, "name") || !Object.hasOwn(value, "arguments")) {
      throw invalid("Native JSON call requires name and arguments");
    }
    return validateNative(value.name, value.arguments, catalog);
  }

  const fn = /^<function=([a-z][a-z0-9._-]{1,63})>\s*([\s\S]*?)\s*<\/function>$/.exec(body);
  if (!fn) throw invalid("Native call requires a single named function");
  const [, id, parameters] = fn, tool = knownTool(catalog, id);
  const fields = Object.create(null);
  const pairs = /<parameter=([a-zA-Z][a-zA-Z0-9_-]{0,63})>\s*([\s\S]*?)\s*<\/parameter>\s*/y;
  let offset = 0;
  while (offset < parameters.length) {
    pairs.lastIndex = offset;
    const match = pairs.exec(parameters);
    if (!match || offset >= pairs.lastIndex) throw invalid("Malformed native tool parameter");
    const [, name, raw] = match;
    if (!Object.hasOwn(tool.args, name) || Object.hasOwn(fields, name)) throw invalid("Duplicate or unknown tool parameter");
    if (/<\/?(?:tool_call|function|parameter)(?:[=>]|\s)/u.test(raw)) throw invalid("Nested native tool envelope");
    const jsonValue = /^[{["-]|^\d|^(?:true|false|null)$/u.test(raw);
    fields[name] = tool.args[name].type === "string" && !jsonValue ? raw : uniqueJson(raw);
    offset = pairs.lastIndex;
  }
  return validateNative(id, Object.fromEntries(Object.entries(fields)), catalog);
}

export function parseModelCommand(content, { catalog = [] } = {}) {
  if (typeof content !== "string" || Buffer.byteLength(content) > maximumBytes || !content.isWellFormed()) {
    throw invalid("Model command is missing, invalid Unicode, or too large");
  }
  const source = content.trim();
  if (source.startsWith("<tool_call>")) return { command: nativeBody(source, catalog), format: "native_tool" };
  const fence = /^\x60\x60\x60(?:json)?[ \t]*\r?\n([\s\S]+?)\r?\n\x60\x60\x60$/iu.exec(source);
  const command = uniqueJson(fence ? fence[1] : source);
  if (!plain(command)) throw invalid("Expected one command object");
  return { command, format: fence ? "fenced_json" : "json" };
}

export function plannerCommand(command) {
  if (!Object.hasOwn(command, "tool")) return command;
  if (typeof command.tool !== "string" || !plain(command.args) ||
      Object.keys(command).some(name => !["tool", "args", "final"].includes(name)) ||
      (Object.hasOwn(command, "final") && typeof command.final !== "boolean")) return command;
  return { s: [[command.tool, command.args]] };
}

export function namedReferenceProjection(value, shape) {
  if (!shape || !plain(value) || Object.keys(value).length !== 1 || typeof value["@"] !== "string") return value;
  const keys = Object.keys(shape), match = /^[1-9]\d*\.([a-zA-Z][a-zA-Z0-9_-]{0,63})$/.exec(value["@"]);
  if (keys.length !== 1 || match?.[1] !== keys[0]) return value;
  return { [keys[0]]: value };
}

export function toolEvidence(value, fields) {
  const reference = item => plain(item) && Object.keys(item).length === 1 && typeof item["@"] === "string" && /^[1-9]\d*(?:\.|$)/.test(item["@"]);
  if (reference(value)) return true;
  return plain(value) && fields.every(field => Object.hasOwn(value, field) && reference(value[field]));
}
