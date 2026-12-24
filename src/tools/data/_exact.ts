/**
 * JSON numbers that a JavaScript number cannot hold (a 64-bit id, 1e400): kept as they were
 * typed, so that they can be compared and written back without rounding.
 */
export class ExactNumber {
  constructor(readonly text: string) {}

  toString(): string {
    return this.text;
  }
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

/** An integer written out in digits, past what a JavaScript number holds one by one. */
function isLargeInteger(n: string): boolean {
  return /^-?\d+$/.test(n) && !Number.isSafeInteger(Number(n));
}

/** A JSON number as a JavaScript number, or as an ExactNumber when that would round it. */
export function exactNumber(n: string): number | ExactNumber {
  return isExact(n) ? Number(n) : new ExactNumber(n);
}

export function isNumeric(v: unknown): v is number | ExactNumber {
  return typeof v === "number" ? Number.isFinite(v) : v instanceof ExactNumber;
}

/** Orders two numbers by all their digits: negative, zero or positive, as a sort expects. */
export function compareNumbers(a: number | ExactNumber, b: number | ExactNumber): number {
  if (typeof a === "number" && typeof b === "number") return a < b ? -1 : a > b ? 1 : 0;
  const read = (v: number | ExactNumber) => {
    const [digits = "0", exponent = "0"] = decimal(String(v)).replace(/^-/, "").split("e");
    return { digits, size: digits.length + Number(exponent) };
  };
  const sign = (v: number | ExactNumber) => {
    const d = decimal(String(v));
    return d === "0" ? 0 : d.startsWith("-") ? -1 : 1;
  };
  if (sign(a) !== sign(b)) return sign(a) - sign(b);
  const x = read(a);
  const y = read(b);
  // Both start with a digit that is not zero: the longer one is larger, then the digits decide.
  const order = x.size - y.size || (x.digits < y.digits ? -1 : x.digits > y.digits ? 1 : 0);
  return order * sign(a);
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
  return keepNumbers(text, value, (n) => !isExact(n));
}

/**
 * The same, with an ExactNumber for each large integer, rounded or not: once read, nothing
 * tells the id 9007199254740992 from a measure written 9.007199254740992e15.
 */
export function withLargeIntegers(text: string, value: unknown): unknown {
  return keepNumbers(text, value, isLargeInteger);
}

/** With an ExactNumber for each number that was rounded, and for each large integer. */
export function withWholeNumbers(text: string, value: unknown): unknown {
  return keepNumbers(text, value, (n) => !isExact(n) || isLargeInteger(n));
}

function keepNumbers(text: string, value: unknown, keep: (n: string) => boolean): unknown {
  const kept: string[] = [];
  let mark = "";
  const guarded = text.replace(STRING_OR_NUMBER, (token) => {
    if (token.startsWith('"') || !keep(token)) return token;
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
