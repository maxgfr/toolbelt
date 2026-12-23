import { describe, expect, it } from "bun:test";
import { parseExactJson } from "../json/logic";
import { parseEnv, quoteValue, toEnv } from "./logic";

describe("env", () => {
  it("parses keys, quotes, comments and export", () => {
    const r = parseEnv(
      [
        "# database",
        "export DB_HOST=localhost",
        "DB_PORT = 5432 # inline comment",
        'GREETING="Hello\\nWorld \\"quoted\\""',
        "RAW='no $escapes\\n here # not a comment'",
        "URL=https://x.io/a#frag",
        "EMPTY=",
        "  SPACED=  value with spaces  ",
        "NAME=Zoé 🎉",
      ].join("\n"),
    );
    expect(r.values).toEqual({
      DB_HOST: "localhost",
      DB_PORT: "5432",
      GREETING: 'Hello\nWorld "quoted"',
      RAW: "no $escapes\\n here # not a comment",
      URL: "https://x.io/a#frag",
      EMPTY: "",
      SPACED: "value with spaces",
      NAME: "Zoé 🎉",
    });
    expect(r.issues).toEqual([]);
    expect(r.duplicates).toEqual([]);
  });

  it("reads multiline values in quotes", () => {
    const r = parseEnv('KEY="-----BEGIN-----\nabc  \n-----END-----"\nNEXT=1\nB=`x\ny`');
    expect(r.values).toEqual({
      KEY: "-----BEGIN-----\nabc  \n-----END-----",
      NEXT: "1",
      B: "x\ny",
    });
  });

  it("reports duplicates, bad lines and unclosed quotes", () => {
    const r = parseEnv('A=1\nnot a pair\n1BAD=x\nA=2\nB="open\nC=3');
    expect(r.values.A).toBe("2");
    expect(r.duplicates).toEqual([{ key: "A", lines: [1, 4] }]);
    expect(r.issues).toEqual([
      { code: "no-equals", line: 2 },
      { code: "bad-key", line: 3, key: "1BAD" },
      { code: "unterminated", line: 5, key: "B" },
    ]);
    expect(r.values.C).toBe("3");
    expect(parseEnv("")).toEqual({ values: {}, issues: [], duplicates: [] });
  });

  it("writes .env from JSON, quoting only when needed", () => {
    const r = toEnv(
      { HOST: "db.local", MSG: 'say "hi"\nbye', PORT: 5432, ON: true, NONE: null, LIST: [1, "a"] },
      { exportPrefix: false, sort: false },
    );
    expect(r).toEqual({
      ok: true,
      text: 'HOST=db.local\nMSG="say \\"hi\\"\\nbye"\nPORT=5432\nON=true\nNONE=\nLIST=\'[1,"a"]\'\n',
      badKeys: [],
      nested: ["LIST"],
    });
    const s = toEnv({ b: "x y", a: "1", "bad key": "v" }, { exportPrefix: true, sort: true });
    expect(s).toEqual({
      ok: true,
      text: 'export a=1\nexport b="x y"\nexport bad key=v\n',
      badKeys: ["bad key"],
      nested: [],
    });
    expect(toEnv([1], { exportPrefix: false, sort: false })).toEqual({ ok: false });
  });

  it("writes $, backslashes and double quotes so that every reader gives them back", () => {
    expect(quoteValue("pa$$word")).toBe("'pa$$word'");
    expect(quoteValue("C:\\new\\dir")).toBe("'C:\\new\\dir'");
    expect(quoteValue('{"a":1}')).toBe("'{\"a\":1}'");
    // A single quote or a line break inside leaves double quotes as the only way.
    expect(quoteValue("it's $5")).toBe('"it\'s $5"');
    const values = { A: "pa$$word", B: "C:\\new\\dir", C: "it's $5" };
    const w = toEnv(values, { exportPrefix: false, sort: false });
    expect(w.ok && parseEnv(w.text).values).toEqual(values);
  });

  it("round-trips", () => {
    const values = { A: 'q"uote', B: "multi\nline", C: "back\\slash", D: "#hash", E: "" };
    const w = toEnv(values, { exportPrefix: false, sort: false });
    expect(w.ok && parseEnv(w.text).values).toEqual(values);
    expect(quoteValue("simple-value_1.2")).toBe("simple-value_1.2");
  });

  it("writes a 64-bit id of the JSON as it was typed", () => {
    const p = parseExactJson('{"ID":9007199254740993,"IDS":[9007199254740995]}');
    if (!p.ok) throw new Error("not read");
    const w = toEnv(p.value, { exportPrefix: false, sort: false });
    expect(w.ok && w.text.trim()).toBe("ID=9007199254740993\nIDS='[9007199254740995]'");
  });
});
