import { describe, expect, it } from "bun:test";
import { githubSlug, headings, renderMarkdown, tableOfContents } from "./logic";

const GFM = { gfm: true, breaks: false };

describe("markdown", () => {
  it("renders headings, emphasis and lists", () => {
    const html = renderMarkdown("# Title\n\nSome *em* and **strong**.\n\n- a\n- b", GFM);
    expect(html).toContain("<h1>Title</h1>");
    expect(html).toContain("<em>em</em>");
    expect(html).toContain("<strong>strong</strong>");
    expect(html).toContain("<li>a</li>");
  });

  it("renders GitHub tables and strikethrough only with GFM", () => {
    const md = "| a | b |\n|---|---|\n| 1 | 2 |\n\n~~gone~~";
    expect(renderMarkdown(md, GFM)).toContain("<table>");
    expect(renderMarkdown(md, GFM)).toContain("<del>gone</del>");
    expect(renderMarkdown(md, { gfm: false, breaks: false })).not.toContain("<table>");
  });

  it("turns single newlines into <br> on request", () => {
    expect(renderMarkdown("a\nb", { gfm: true, breaks: true })).toContain("<br>");
    expect(renderMarkdown("a\nb", GFM)).not.toContain("<br>");
  });

  it("renders empty input as nothing", () => {
    expect(renderMarkdown("", GFM)).toBe("");
    expect(tableOfContents("")).toBe("");
  });

  it("keeps the underscores and stars of a heading that are not emphasis", () => {
    const md = "# The `__init__` method\n\n# my_env_var\n\n# 2 * 3\n\n# _Soft_ [link](x.md)";
    expect(headings(md)).toEqual([
      { depth: 1, text: "The __init__ method", slug: "the-__init__-method" },
      { depth: 1, text: "my_env_var", slug: "my_env_var" },
      { depth: 1, text: "2 * 3", slug: "2--3" },
      { depth: 1, text: "Soft link", slug: "soft-link" },
    ]);
  });

  it("builds a table of contents with GitHub anchors", () => {
    const md = "# Intro\n\n## Getting *started*\n\n## Getting started\n\n### Café & co.";
    expect(headings(md).map((h) => h.slug)).toEqual([
      "intro",
      "getting-started",
      "getting-started-1",
      "café--co",
    ]);
    expect(tableOfContents(md)).toBe(
      "- [Intro](#intro)\n  - [Getting started](#getting-started)\n  - [Getting started](#getting-started-1)\n    - [Café & co.](#café--co)",
    );
    expect(githubSlug("Hello, World!")).toBe("hello-world");
  });
});
