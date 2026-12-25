/**
 * Production build: Bun.build on index.html with hashed chunks (one per tool,
 * loaded when it is opened) and relative paths (they work wherever the site is
 * served), a CSP injected into the page, and a service worker that precaches
 * every file so the whole toolbox works offline.
 *
 * The CSP allows no network access at all beyond the site itself: no inline
 * script, no eval (WebAssembly compilation only, for the hash functions), no
 * third-party anything. The build fails if index.html has an inline script or
 * a reference to another origin.
 */
import { createHash } from "node:crypto";
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { CATEGORIES } from "../src/tools/registry";

const ROOT = resolve(import.meta.dir, "..");

export const CSP = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self'",
  "connect-src 'self'",
  "img-src 'self' blob: data:",
  "media-src 'self' blob:",
  "worker-src 'self'",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

const SITE = "https://toolbelt.maxgfr.fr/";

const DESCRIPTION =
  "Count characters, compare files, format JSON, decode a JWT, work out VAT or a loan, resize an image. The tools work offline and your input stays on your device.";

/** What the site is, for search engines (schema.org). */
const STRUCTURED_DATA = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "toolbelt",
  url: SITE,
  description: DESCRIPTION,
  image: `${SITE}og.png`,
  applicationCategory: "UtilitiesApplication",
  operatingSystem: "Any",
  inLanguage: ["en", "fr", "de"],
  isAccessibleForFree: true,
  offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
  sameAs: "https://github.com/maxgfr/toolbelt",
  author: { "@type": "Person", name: "Maxime Golfier", url: "https://maxgfr.fr/" },
};

/** The tags the build adds to index.html, whose title is also the one of a shared link. */
export function headInject(title: string): string {
  return [
    `<meta http-equiv="Content-Security-Policy" content="${CSP}" />`,
    `<meta name="referrer" content="no-referrer" />`,
    `<meta name="color-scheme" content="light dark" />`,
    `<meta name="theme-color" content="#0f766e" />`,
    `<meta name="description" content="${DESCRIPTION}" />`,
    `<link rel="canonical" href="${SITE}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="toolbelt" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${DESCRIPTION}" />`,
    `<meta property="og:url" content="${SITE}" />`,
    `<meta property="og:image" content="${SITE}og.png" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:locale" content="en_US" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<link rel="icon" href="./favicon.ico" sizes="48x48" />`,
    `<link rel="icon" href="./icon.svg" type="image/svg+xml" />`,
    `<link rel="manifest" href="./manifest.webmanifest" />`,
    `<script type="application/ld+json">${JSON.stringify(STRUCTURED_DATA)}</script>`,
  ].join("\n    ");
}

/** A plain-text index of the tools, for agents and search engines. */
export function llmsTxt(): string {
  const lines = [
    "# toolbelt",
    "",
    `> ${DESCRIPTION}`,
    "",
    "Every tool runs in the browser; open one with its URL. English, French and German.",
  ];
  for (const c of CATEGORIES) {
    lines.push("", `## ${c.title.en}`, "");
    for (const t of c.tools) lines.push(`- [${t.title.en}](${SITE}#/${t.id}): ${t.desc.en}`);
  }
  return `${lines.join("\n")}\n`;
}

export interface BuildOptions {
  outdir?: string;
  minify?: boolean;
}

function fail(msg: string): never {
  throw new Error(`build: ${msg}`);
}

async function listFiles(dir: string, base = dir): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listFiles(p, base)));
    else out.push(relative(base, p).split("\\").join("/"));
  }
  return out.sort();
}

/**
 * Throws if the HTML has an inline script, inline handler, inline style or external URL. Two tags
 * that load nothing are allowed: the JSON-LD description of the site, and its canonical address.
 */
export function auditHtml(html: string, page = "index.html"): void {
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attrs = m[1] ?? "";
    const body = (m[2] ?? "").trim();
    if (attrs === ' type="application/ld+json"') {
      JSON.parse(body);
      continue;
    }
    if (!/\bsrc\s*=/.test(attrs) || body.length > 0) fail(`inline <script> found in ${page}`);
  }
  if (/\son[a-z]+\s*=/i.test(html)) fail(`inline event handler found in ${page}`);
  if (/<style\b/i.test(html)) fail(`inline <style> found in ${page}`);
  const canonical = `<link rel="canonical" href="${SITE}" />`;
  for (const m of html.replace(canonical, "").matchAll(/\b(?:src|href)\s*=\s*"([^"]*)"/gi)) {
    const url = m[1] ?? "";
    if (/^(?:[a-z]+:)?\/\//i.test(url)) fail(`external URL in ${page}: ${url}`);
    if (url.startsWith("/")) fail(`absolute path in ${page} (works under no other base): ${url}`);
  }
}

/** Files the service worker leaves to the network. */
export function isOnlineOnly(file: string): boolean {
  return (
    file.startsWith("about/") || ["move.html", "robots.txt", "sitemap.xml", "og.png"].includes(file)
  );
}

/** A cache-first service worker that precaches the given files, versioned by their content. */
export function serviceWorker(files: string[], version: string): string {
  return `// Generated by scripts/build.ts: precaches every file so toolbelt works offline.
const CACHE = "toolbelt-${version}";
const FILES = ${JSON.stringify(["./", ...files.map((f) => `./${f}`)])};
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
// Other sites may share the origin, as at the old address: only touch toolbelt's own caches.
// Those of earlier versions, oldest first.
const earlier = () =>
  caches.keys().then((keys) => keys.filter((k) => k.startsWith("toolbelt-") && k !== CACHE));
// The version before this one stays: a page still open on it asks for its files, tool by tool.
self.addEventListener("activate", (e) => {
  e.waitUntil(
    earlier()
      .then((keys) => Promise.all(keys.slice(0, -1).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});
const find = (cache, request) =>
  caches.open(cache).then((c) => c.match(request, { ignoreSearch: true }));
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith(
    find(CACHE, e.request)
      .then((hit) => hit || earlier().then((keys) => keys.length && find(keys.at(-1), e.request)))
      .then((hit) => hit || fetch(e.request)),
  );
});
`;
}

export async function build(opts: BuildOptions = {}): Promise<{ outdir: string; files: string[] }> {
  const outdir = resolve(ROOT, opts.outdir ?? "dist");
  const minify = opts.minify ?? true;
  await rm(outdir, { recursive: true, force: true });
  await mkdir(outdir, { recursive: true });

  // 1. The app, one chunk per tool.
  const app = await Bun.build({
    entrypoints: [join(ROOT, "index.html")],
    outdir,
    minify,
    splitting: true,
    target: "browser",
    format: "esm",
    naming: {
      entry: "[name].[ext]",
      chunk: "assets/[name]-[hash].[ext]",
      asset: "assets/[name]-[hash].[ext]",
    },
    define: { "process.env.NODE_ENV": JSON.stringify(minify ? "production" : "development") },
  });
  if (!app.success) {
    for (const log of app.logs) console.error(log);
    fail("app build failed");
  }

  // 2. Static files, and the tool index.
  await cp(join(ROOT, "public"), outdir, { recursive: true });
  await writeFile(join(outdir, "llms.txt"), llmsTxt());

  // 3. Harden the page.
  const path = join(outdir, "index.html");
  let html = await readFile(path, "utf8");
  if (!/<meta charset="utf-8"\s*\/?>/i.test(html))
    fail("index.html must start with <meta charset>");
  const title = html.match(/<title>([^<]+)<\/title>/)?.[1] ?? fail("index.html has no <title>");
  html = html.replace(/(<meta charset="utf-8"\s*\/?>)/i, `$1\n    ${headInject(title)}`);
  auditHtml(html);
  await writeFile(path, html);

  // 4. The service worker, over everything else. Not move.html: it copies the data of the old
  // address, which takes the network anyway. Nor the pages and files meant for search engines.
  const files = (await listFiles(outdir)).filter((f) => f !== "index.html" && !isOnlineOnly(f));
  const hash = createHash("sha256");
  for (const f of [...files, "index.html"]) hash.update(f).update(await readFile(join(outdir, f)));
  await writeFile(join(outdir, "sw.js"), serviceWorker(files, hash.digest("hex").slice(0, 12)));

  return { outdir, files: await listFiles(outdir) };
}

if (import.meta.main) {
  const started = performance.now();
  const res = await build({ minify: !process.argv.includes("--dev") });
  let bytes = 0;
  for (const f of res.files) bytes += (await stat(join(res.outdir, f))).size;
  console.log(
    `built ${res.files.length} files (${(bytes / 1024).toFixed(1)} KiB) in ${Math.round(performance.now() - started)} ms`,
  );
}
