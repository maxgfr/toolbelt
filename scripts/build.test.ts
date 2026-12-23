import { describe, expect, it } from "bun:test";
import { TOOLS } from "../src/tools/registry";
import { auditHtml, CSP, headInject, isOnlineOnly, llmsTxt, serviceWorker } from "./build";

describe("build audit", () => {
  it("refuses inline scripts, handlers, styles and external URLs", () => {
    expect(() => auditHtml("<script>alert(1)</script>")).toThrow("inline <script>");
    expect(() => auditHtml('<img src="x.png" onerror="x()">')).toThrow("inline event handler");
    expect(() => auditHtml("<style>a{}</style>")).toThrow("inline <style>");
    expect(() => auditHtml('<script src="https://cdn.example/x.js"></script>')).toThrow(
      "external URL",
    );
    expect(() => auditHtml('<link href="/abs.css">')).toThrow("absolute path");
    expect(() => auditHtml('<script type="module" src="./index.js"></script>')).not.toThrow();
  });

  it("describes the site to search engines, and allows only that", () => {
    const head = headInject("A title");
    expect(() => auditHtml(head)).not.toThrow();
    expect(head).toContain('<link rel="canonical" href="https://toolbelt.maxgfr.fr/" />');
    expect(head.match(/<meta name="description"/g)).toHaveLength(1);
    expect(() => auditHtml('<link rel="canonical" href="https://other.example/" />')).toThrow(
      "external URL",
    );
    expect(() => auditHtml('<script type="application/ld+json">alert(1)</script>')).toThrow();
    expect(() => auditHtml('<script type="text/javascript">alert(1)</script>')).toThrow(
      "inline <script>",
    );
  });

  it("leaves the pages for search engines out of the offline copy", () => {
    for (const f of ["about/index.html", "about/fr/index.html", "robots.txt", "sitemap.xml"])
      expect(isOnlineOnly(f)).toBe(true);
    expect(isOnlineOnly("assets/about-1a2b.js")).toBe(false);
  });

  it("allows no eval, no inline code and no network beyond the site", () => {
    expect(CSP).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(CSP).not.toContain("'unsafe-eval'");
    expect(CSP).not.toContain("unsafe-inline");
    expect(CSP).toContain("connect-src 'self';");
  });

  it("writes a service worker that precaches the files", () => {
    const sw = serviceWorker(["assets/a.js", "icon.svg"], "abc");
    expect(sw).toContain('"toolbelt-abc"');
    expect(sw).toContain('"./assets/a.js"');
    expect(sw).toContain('"./"');
  });

  it("only deletes toolbelt's own caches (other sites may share the origin)", () => {
    const sw = serviceWorker([], "abc");
    expect(sw).toContain('k.startsWith("toolbelt-")');
    expect(sw).not.toMatch(/caches\.match\(/);
  });

  it("keeps the files of the version before for a page still open on it", async () => {
    const site = "https://site.example/toolbelt/";
    const stores = new Map<string, Map<string, string>>([["other-site", new Map()]]);
    let deployed = "";
    const caches = {
      keys: async () => [...stores.keys()],
      delete: async (k: string) => stores.delete(k),
      open: async (k: string) => {
        const store = stores.get(k) ?? new Map<string, string>();
        stores.set(k, store);
        return {
          addAll: async (files: string[]) => {
            for (const f of files) store.set(new URL(f, site).href, deployed);
          },
          match: async (r: { url: string }) => store.get(r.url),
        };
      },
    };
    /** Installs and activates a version, and returns what then answers a request. */
    const deploy = async (version: string, files: string[]) => {
      deployed = version;
      const on = new Map<string, (e: unknown) => void>();
      const self = {
        addEventListener: (type: string, f: (e: unknown) => void) => on.set(type, f),
        skipWaiting: async () => {},
        clients: { claim: async () => {} },
      };
      const network = async () => "network";
      new Function("self", "caches", "fetch", "location", serviceWorker(files, version))(
        self,
        caches,
        network,
        new URL(site),
      );
      const fire = async (type: string, event: object = {}) => {
        let done: unknown;
        const wait = (p: unknown) => {
          done = p;
        };
        on.get(type)?.({ ...event, waitUntil: wait, respondWith: wait });
        return await done;
      };
      await fire("install");
      await fire("activate");
      return (path: string) =>
        fire("fetch", { request: { method: "GET", url: new URL(path, site).href } });
    };

    await deploy("v1", ["assets/json-1.js"]);
    const second = await deploy("v2", ["assets/json-2.js"]);
    expect(await second("assets/json-1.js")).toBe("v1");
    expect(await second("assets/json-2.js")).toBe("v2");
    expect(await second("./")).toBe("v2");
    expect(await second("assets/other.js")).toBe("network");
    const third = await deploy("v3", ["assets/json-3.js"]);
    expect(await third("assets/json-2.js")).toBe("v2");
    // One version back is enough.
    expect(await third("assets/json-1.js")).toBe("network");
    expect([...stores.keys()]).toEqual(["other-site", "toolbelt-v2", "toolbelt-v3"]);
  });

  it("lists every tool in llms.txt", () => {
    const txt = llmsTxt();
    for (const t of TOOLS) expect(txt).toContain(`#/${t.id})`);
  });
});
