import { describe, expect, it } from "bun:test";
import { formatJson, jsonInfo, parseJson, position } from "./logic";

describe("json", () => {
  it("parses valid JSON", () => {
    expect(parseJson('{"a":1}')).toEqual({ ok: true, value: { a: 1 } });
  });

  it("reports where invalid JSON breaks", () => {
    const r = parseJson('{\n  "a": 1,\n}');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.line).toBe(3);
  });

  it("maps offsets to lines and columns", () => {
    expect(position("ab\ncd", 4)).toEqual({ line: 2, column: 2 });
  });

  it("formats, minifies and sorts keys", () => {
    const v = { b: 1, a: [1, { d: 1, c: 2 }] };
    expect(formatJson(v, "min", true)).toBe('{"a":[1,{"c":2,"d":1}],"b":1}');
    expect(formatJson({ a: 1 }, "2")).toBe('{\n  "a": 1\n}');
    expect(formatJson({ a: 1 }, "tab")).toBe('{\n\t"a": 1\n}');
  });

  it("keeps the digits a JavaScript number cannot hold", () => {
    const format = (text: string, sort = false) => {
      const r = parseJson(text);
      return r.ok ? formatJson(r.value, "min", sort, text) : "";
    };
    expect(format('{"b": 12345678901234567890, "a": [9007199254740993, 1e400]}')).toBe(
      '{"b":12345678901234567890,"a":[9007199254740993,1e400]}',
    );
    expect(format('{"b": 0.12345678901234567891, "a": 1}', true)).toBe(
      '{"a":1,"b":0.12345678901234567891}',
    );
    expect(format("-12345678901234567890")).toBe("-12345678901234567890");
    // Numbers that are exact are written as before, and digits inside a string are text.
    expect(format('[1.0, 1e2, 0.1, 9007199254740992, "12345678901234567890"]')).toBe(
      '[1,100,0.1,9007199254740992,"12345678901234567890"]',
    );
  });

  it("does not take a key or a string for a number it kept", () => {
    const format = (text: string) => {
      const r = parseJson(text);
      return r.ok ? formatJson(r.value, "min", false, text) : "";
    };
    // The same characters, each spelled with other escapes.
    expect(format('{"\\u0000\\u006eumber:0":1,"id":9007199254740993}')).toBe(
      '{"\\u0000number:0":1,"id":9007199254740993}',
    );
    expect(format('["\\u0000num\\u0062er:0",9007199254740993,"\\u0000number_:0"]')).toBe(
      '["\\u0000number:0",9007199254740993,"\\u0000number_:0"]',
    );
  });

  it("keeps a __proto__ key when sorting", () => {
    const r = parseJson('{"b":1,"__proto__":{"x":1}}');
    expect(r.ok && formatJson(r.value, "min", true)).toBe('{"__proto__":{"x":1},"b":1}');
  });

  it("measures structure", () => {
    expect(jsonInfo({ a: [1, 2], b: { c: 1 } })).toEqual({
      keys: 3,
      depth: 2,
      arrays: 1,
      objects: 2,
    });
  });
});
