export function isWellFormedJsonText(value, depth = 0) {
  if (depth > 32) return false;
  if (typeof value === "string") return value.isWellFormed();
  if (Array.isArray(value)) return value.every(item => isWellFormedJsonText(item, depth + 1));
  if (value && typeof value === "object") return Object.entries(value).every(([key, item]) =>
    key.isWellFormed() && isWellFormedJsonText(item, depth + 1));
  return true;
}

export const countWords = source => (source.match(/[\p{L}\p{N}]+/gu) ?? []).length;

export function sliceScalars(source, start, end) {
  const low = value => value >= 0xdc00 && value <= 0xdfff;
  const high = value => value >= 0xd800 && value <= 0xdbff;
  const first = low(source.charCodeAt(start)) && high(source.charCodeAt(start - 1)) ? start + 1 : start;
  const last = high(source.charCodeAt(end - 1)) && low(source.charCodeAt(end)) ? end - 1 : end;
  return source.slice(first, last);
}
