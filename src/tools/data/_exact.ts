/**
 * JSON numbers that a JavaScript number cannot hold (a 64-bit id, 1e400): kept as they were
 * typed, so that they can be compared and written back without rounding.
 */
export class ExactNumber {
  constructor(readonly text: string) {}
}

/** The value of a JSON number as significant digits and a power of ten: "-1.50" → "-15e-1". */
export function decimal(n: string): string {
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(n);
  if (!m) return n;
  const all = `${m[2]}${m[3] ?? ""}`.replace(/^0+/, "");
  const digits = all.replace(/0+$/, "");
  if (!digits) return "0";
  const exponent = Number(m[4] ?? 0) - (m[3] ?? "").length + all.length - digits.length;
  return `${m[1]}${digits}e${exponent}`;
}

/** False for a number that JSON.parse rounds: a 64-bit id, more than 17 digits, 1e400. */
function isExact(n: string): boolean {
  const v = Number(n);
  return Number.isFinite(v) && decimal(String(v)) === decimal(n);
}

/** A string (escaped as JSON writes it) that `json`, written by JSON.stringify, does not hold. */
function freeMark(json: string): string {
  let mark = "\\u0000number";
  while (json.includes(mark)) mark += "_";
  return mark;
}

const STRING_OR_NUMBER = /"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;

/**
 * `value`, read from the valid JSON `text`, with an ExactNumber for each number that was
 * rounded. The very same `value` when none was.
 */
export function withExactNumbers(text: string, value: unknown): unknown {
  const kept: string[] = [];
  let mark = "";
  const guarded = text.replace(STRING_OR_NUMBER, (token) => {
    if (token.startsWith('"') || isExact(token)) return token;
    // Compared with the value written back, not with the text: a string there can spell the
    // mark with other escapes.
    mark ||= freeMark(JSON.stringify(value));
    kept.push(token);
    return `"${mark}:${kept.length - 1}"`;
  });
  if (!kept.length) return value;
  const prefix = `${JSON.parse(`"${mark}"`)}:`;
  return JSON.parse(guarded, (_key, v) =>
    typeof v === "string" && v.startsWith(prefix)
      ? new ExactNumber(kept[Number(v.slice(prefix.length))] ?? "0")
      : v,
  );
}

/** JSON.stringify that writes each ExactNumber as it was typed. `change` maps the other values. */
export function stringifyExact(
  value: unknown,
  space?: string | number,
  change: (v: unknown) => unknown = (v) => v,
): string {
  let found = false;
  const plain = JSON.stringify(
    value,
    (_key, v) => {
      if (!(v instanceof ExactNumber)) return change(v);
      found = true;
      return 0;
    },
    space,
  );
  if (!found) return plain;
  const mark = freeMark(plain);
  const prefix = `${JSON.parse(`"${mark}"`)}:`;
  const kept: string[] = [];
  return JSON.stringify(
    value,
    (_key, v) => (v instanceof ExactNumber ? `${prefix}${kept.push(v.text) - 1}` : change(v)),
    space,
  ).replace(/"\\u0000number_*:(\d+)"/g, (all, i: string) =>
    all.startsWith(`"${mark}:`) ? (kept[Number(i)] ?? all) : all,
  );
}
