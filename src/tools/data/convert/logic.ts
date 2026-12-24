/**
 * JSON ↔ YAML ↔ TOML. Input format can be detected; every parser reports the
 * line and column of its first error. TOML dates become ISO text elsewhere.
 * Integers too large for a JavaScript number go through as ExactNumber.
 */
import { parse as parseToml, stringify as stringifyToml, TomlError } from "smol-toml";
import { parseAllDocuments, stringify as stringifyYaml } from "yaml";
import { ExactNumber, stringifyExact, withWholeNumbers } from "../_exact";
import { isPlainObject, type Located, plain, setKey } from "../_shared";
import { parseJson } from "../json/logic";

export type Format = "json" | "yaml" | "toml";
export type Indent = "2" | "4";

export type Parsed = { ok: true; value: unknown; format: Format } | ({ ok: false } & Located);

/** A best guess at the format of a text: valid JSON, then TOML-looking first line, else YAML. */
export function detect(text: string): Format {
  const t = text.trimStart();
  if (t.startsWith("{") || parseJson(t).ok) return "json";
  const first = t
    .split(/\r?\n/)
    .map((x) => x.trim())
    .find((x) => x && !x.startsWith("#"));
  if (first && /^(\[\[?[\w."' -]+\]\]?|[\w."'-]+\s*=)/.test(first) && !/^[\w"'-]+\s*:/.test(first))
    return "toml";
  return "yaml";
}

/** The value with each leaf (anything but an array or an object) passed through `leaf`. */
function mapLeaves(value: unknown, leaf: (v: unknown) => unknown): unknown {
  if (Array.isArray(value)) return value.map((v) => mapLeaves(v, leaf));
  if (!isPlainObject(value)) return leaf(value);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) setKey(out, k, mapLeaves(v, leaf));
  return out;
}

/** What the YAML and TOML readers give for an integer → a number, or its digits when too large. */
function fromBigInt(v: unknown): unknown {
  if (typeof v !== "bigint") return v;
  const n = Number(v);
  return Number.isSafeInteger(n) ? n : new ExactNumber(String(v));
}

/** Back to what the YAML and TOML writers know. TOML integers stop at 64 bits, then floats. */
function toBigInt(v: unknown, format: "yaml" | "toml"): unknown {
  if (!(v instanceof ExactNumber)) return v;
  if (!/^-?\d+$/.test(v.text)) return Number(v.text);
  const n = BigInt(v.text);
  return format === "toml" && BigInt.asIntN(64, n) !== n ? Number(n) : n;
}

function firstLine(msg: string): string {
  return (msg.split("\n")[0] ?? msg).trim();
}

export function parseAs(text: string, format: Format): Parsed {
  if (format === "json") {
    const r = parseJson(text);
    return r.ok ? { ok: true, value: withWholeNumbers(text, r.value), format } : r;
  }
  if (format === "toml") {
    try {
      const value = mapLeaves(parseToml(text, { integersAsBigInt: "asNeeded" }), fromBigInt);
      return { ok: true, value, format };
    } catch (err) {
      if (err instanceof TomlError)
        return {
          ok: false,
          message: firstLine(err.message).replace(/^Invalid TOML document:\s*/, ""),
          line: err.line,
          column: err.column,
        };
      return { ok: false, message: String(err), line: 1, column: 1 };
    }
  }
  try {
    const docs = parseAllDocuments(text, { intAsBigInt: true });
    const list = Array.isArray(docs) ? docs : [];
    for (const d of list) {
      const e = d.errors[0];
      if (e) {
        const pos = e.linePos?.[0];
        return {
          ok: false,
          message: firstLine(e.message).replace(/ at line \d+, column \d+:?$/, ""),
          line: pos?.line ?? 1,
          column: pos?.col ?? 1,
        };
      }
    }
    // Several documents (---) become an array.
    const values = list.map((d) => mapLeaves(d.toJS({ maxAliasCount: 1000 }), fromBigInt));
    const value = values.length === 1 ? values[0] : values.length ? values : null;
    return { ok: true, value, format };
  } catch (err) {
    // e.g. too many aliases (a "billion laughs" document).
    return {
      ok: false,
      message: err instanceof Error ? err.message : String(err),
      line: 1,
      column: 1,
    };
  }
}

/** Parses with the given format, or detects it ("auto"). */
export function parseInput(text: string, format: Format | "auto"): Parsed {
  return parseAs(text, format === "auto" ? detect(text) : format);
}

export type Written = { ok: true; text: string; warning?: "nulls" } | { ok: false; error: string };

function hasNull(v: unknown): boolean {
  if (v === null) return true;
  if (Array.isArray(v)) return v.some(hasNull);
  if (isPlainObject(v)) return Object.values(v).some(hasNull);
  return false;
}

/** Writes a value in a format. TOML needs a table at the root and has no null. */
export function write(value: unknown, format: Format, indent: Indent = "2"): Written {
  const n = Number(indent);
  try {
    if (format === "json") return { ok: true, text: stringifyExact(plain(value), n) ?? "" };
    if (format === "yaml") {
      const v = mapLeaves(plain(value), (x) => toBigInt(x, "yaml"));
      return { ok: true, text: stringifyYaml(v, { indent: n, lineWidth: 0 }) };
    }
    if (!isPlainObject(value)) return { ok: false, error: "root" };
    const text = stringifyToml(mapLeaves(value, (x) => toBigInt(x, "toml")));
    return hasNull(value) ? { ok: true, text, warning: "nulls" } : { ok: true, text };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export const EXTENSIONS: Record<Format, string> = { json: "json", yaml: "yaml", toml: "toml" };
