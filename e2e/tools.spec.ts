/**
 * Every tool opens in English and in French without an error and without a
 * single request outside the site; then a few real round trips.
 */
import { deflateRawSync } from "node:zlib";
import { expect, type Page, test } from "@playwright/test";
import { TOOLS } from "../src/tools/registry";

function watch(page: Page, origin: string) {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(`console error: ${m.text()}`);
  });
  page.on("request", (r) => {
    const url = r.url();
    if (!url.startsWith(origin) && !url.startsWith("data:") && !url.startsWith("blob:"))
      problems.push(`external request: ${url}`);
  });
  return problems;
}

async function openTool(page: Page, id: string, lang: "en" | "fr" | "de") {
  await page.addInitScript((l) => localStorage.setItem("toolbelt:lang", l), lang);
  await page.goto(`./#/${id}`);
  await expect(page.locator(".tool-head h1")).toBeVisible();
  await expect(page.locator(".tool-body > p.muted", { hasText: /Loading|Chargement/ })).toHaveCount(
    0,
  );
  await expect(page.locator(".tool-body .error-note", { hasText: /failed to load/ })).toHaveCount(
    0,
  );
}

for (const lang of ["en", "fr", "de"] as const) {
  test.describe(`every tool opens (${lang})`, () => {
    for (const tool of TOOLS) {
      test(tool.id, async ({ page, baseURL }) => {
        const problems = watch(page, new URL(baseURL ?? "").origin);
        await openTool(page, tool.id, lang);
        await expect(page.locator(".tool-head h1")).toHaveText(tool.title[lang] ?? tool.title.en);
        await expect(page.locator("html")).toHaveAttribute("lang", lang);
        await page.waitForTimeout(150);
        expect(problems).toEqual([]);
      });
    }
  });
}

for (const id of ["bytes", "units"]) {
  test(`every copy button of ${id} has a name`, async ({ page }) => {
    await openTool(page, id, "en");
    const rows = page.locator(".tool-body tbody tr").filter({ has: page.locator(".btn") });
    const count = await rows.count();
    expect(count).toBeGreaterThan(5);
    await expect(rows.getByRole("button", { name: "Copy", exact: true })).toHaveCount(count);
  });
}

test("the home page lists and filters the tools", async ({ page }) => {
  await page.goto("./");
  await expect(page.locator(".card")).toHaveCount(TOOLS.length);
  await page.getByRole("searchbox").first().fill("diff");
  await expect(page.locator(".card").first()).toContainText(/diff/i);
  await page.getByRole("searchbox").first().press("Enter");
  await expect(page).toHaveURL(/#\/diff$/);
});

test("the palette jumps to a tool", async ({ page }) => {
  await page.goto("./");
  await page.keyboard.press("ControlOrMeta+k");
  const dialog = page.locator("dialog.palette");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("searchbox").fill("json");
  await dialog.getByRole("searchbox").press("Enter");
  await expect(page).toHaveURL(/#\/json$/);
});

test("two texts that only differ by the final line break are not identical", async ({ page }) => {
  await page.goto("./#/diff");
  await page.locator("textarea").nth(0).fill("a\n");
  await page.locator("textarea").nth(1).fill("a");
  await expect(page.locator(".diff-summary")).toContainText("The final line break was removed.");
  await expect(page.getByRole("button", { name: "Download .patch" })).toBeEnabled();
  await page.locator("textarea").nth(1).fill("a\n");
  await expect(page.locator(".diff-same-note")).toBeVisible();
});

test("converting from a zone in its repeated hour keeps the instant", async ({ page }) => {
  const s = deflateRawSync(
    JSON.stringify({
      source: "UTC",
      date: "2024-11-03",
      time: "06:30",
      targets: ["America/New_York"],
    }),
  ).toString("base64url");
  await page.goto(`./#/timezones?s=${s}`);
  const instant = page.getByText(/^UTC instant:/);
  await expect(instant).toContainText("2024-11-03T06:30:00Z");
  await page.getByRole("button", { name: "Convert from this zone" }).click();
  await expect(page.locator(".tz-source")).toContainText("01:30");
  await expect(instant).toContainText("2024-11-03T06:30:00Z");
});

test("the counter counts", async ({ page }) => {
  await page.goto("./#/counter");
  await page.locator("textarea").fill("Hello world. How are you?\n\nFine!");
  const stat = (label: string) =>
    page.locator(".stat", { has: page.locator("dt", { hasText: new RegExp(`^${label}$`) }) });
  await expect(stat("Words").locator("dd")).toHaveText("6");
  await expect(stat("Paragraphs").locator("dd")).toHaveText("2");
});

test("an input too large for the shared storage is not remembered, and the page says so", async ({
  page,
}) => {
  await openTool(page, "counter", "en");
  await page.locator("textarea").fill("x".repeat(60_000));
  await expect(page.locator(".tool-body .error-note")).toContainText("too large to be remembered");
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => localStorage.getItem("toolbelt:counter:text"))).toBeNull();
  await page.locator("textarea").fill("short");
  await expect(page.locator(".tool-body .error-note")).toHaveCount(0);
});

test("the diff compares two files", async ({ page }) => {
  await page.goto("./#/diff");
  const [a, b] = [page.locator("textarea").nth(0), page.locator("textarea").nth(1)];
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open a file" }).first().click();
  await (await chooser).setFiles({
    name: "a.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("one\ntwo\nthree\n"),
  });
  await expect(a).toHaveValue("one\ntwo\nthree\n");
  await b.fill("one\n2\nthree\nfour\n");
  await expect(page.locator(".diff-summary")).toContainText("+1");
  await expect(page.locator(".diff-split .hl-add")).toHaveCount(2);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download .patch" }).click();
  expect((await download).suggestedFilename()).toBe("modified.patch");
});

test("printing a Markdown file prints the rendered document alone", async ({ page }) => {
  await page.goto("./#/markdown");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open a file" }).first().click();
  await (await chooser).setFiles({
    name: "notes.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("# Notes\n\n- **one**\n- two\n"),
  });
  await expect(page.getByRole("button", { name: "Print the document" })).toBeEnabled();
  await page.emulateMedia({ media: "print" });
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await expect(page.locator("#print-root h1")).toHaveText("Notes");
  await expect(page.locator("#print-root strong")).toHaveText("one");
  await expect(page.locator(".tool-page")).toBeHidden();
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(page.locator("#print-root")).toHaveCount(0);
  await expect(page.locator(".tool-page")).toBeVisible();
  // Elsewhere the page itself prints, without the top bar.
  await page.goto("./#/counter");
  await expect(page.locator(".tool-head h1")).toBeVisible();
  await expect(page.locator(".topbar")).toBeHidden();
});

test("a share link carries the input", async ({ page, context, baseURL }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: new URL(baseURL ?? "").origin,
  });
  await page.goto("./#/json");
  await page.locator("textarea").first().fill('{"shared":true}');
  await page.getByRole("button", { name: "Copy a link with this input" }).click();
  await expect(page.locator(".toast-success")).toBeVisible();
  const url = await page.evaluate(() => navigator.clipboard.readText());
  expect(url).toContain("#/json?s=");

  const other = await context.newPage();
  await other.addInitScript(() => localStorage.clear());
  await other.goto(url);
  await expect(other.locator("textarea").first()).toHaveValue('{"shared":true}');
  await expect(other).toHaveURL(/#\/json$/);
});

test("a VAT link says the country and the currency its reader would not have by default", async ({
  page,
  browser,
  baseURL,
}) => {
  const french = await browser.newContext({
    locale: "fr-FR",
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const theirs = await french.newPage();
  await theirs.goto(new URL("#/vat", baseURL).href);
  await expect(theirs.getByRole("combobox", { name: "Pays", exact: true })).toHaveValue("fr");
  await theirs.getByRole("button", { name: "Copier un lien avec cette saisie" }).click();
  await expect(theirs.locator(".toast-success")).toBeVisible();
  const url = await theirs.evaluate(() => navigator.clipboard.readText());
  await french.close();

  await page.goto(url);
  await expect(page.getByRole("combobox", { name: "Country", exact: true })).toHaveValue("fr");
  await expect(page.getByRole("combobox", { name: "Currency", exact: true })).toHaveValue("EUR");
});

test("the language list translates the page, and the choice stays", async ({ page }) => {
  const counter = TOOLS.find((t) => t.id === "counter");
  await page.goto("./#/counter");
  await page.evaluate(() => localStorage.removeItem("toolbelt:lang"));
  await page.reload();
  await expect(page.locator(".tool-head h1")).toHaveText(counter?.title.en ?? "");
  await page.locator(".lang-select select").selectOption("de");
  await expect(page.locator(".tool-head h1")).toHaveText(counter?.title.de ?? "");
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await page.reload();
  await expect(page.locator(".tool-head h1")).toHaveText(counter?.title.de ?? "");
  await page.locator(".lang-select select").selectOption("fr");
  await expect(page.locator(".tool-head h1")).toHaveText(counter?.title.fr ?? "");
});

test("the French page opens the app in French for that visit, and a language picked there wins", async ({
  page,
}) => {
  const html = page.locator("html");
  await page.goto("./about/fr/index.html");
  await page.getByRole("link", { name: "Ouvrir toolbelt" }).click();
  await expect(html).toHaveAttribute("lang", "fr");
  expect(await page.evaluate(() => localStorage.getItem("toolbelt:lang"))).toBeNull();
  await page.goto("./?lang=fr&kept=1");
  await expect(html).toHaveAttribute("lang", "fr");
  await page.locator(".lang-select select").selectOption("en");
  await expect(page).toHaveURL(/\?kept=1/);
  await page.reload();
  await expect(html).toHaveAttribute("lang", "en");
  await page.goto("./?lang=xx");
  await expect(html).toHaveAttribute("lang", "en");
});

for (const [browser, picked] of [
  ["de-DE", "de"],
  ["fr-CA", "fr"],
] as const) {
  test.describe(`a ${browser} browser`, () => {
    test.use({ locale: browser });
    test(`starts in en, and in ${picked} once it is picked`, async ({ page }) => {
      const list = page.locator(".lang-select select");
      await page.goto("./");
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(list).toHaveValue("en");
      expect(await page.evaluate(() => localStorage.getItem("toolbelt:lang"))).toBeNull();
      await list.selectOption(picked);
      await page.reload();
      await expect(page.locator("html")).toHaveAttribute("lang", picked);
      await expect(list).toHaveValue(picked);
    });
  });
}

test("PQBox public key demo generates a key, encrypts, decrypts, and keeps keys out of storage", async ({
  page,
}) => {
  await openTool(page, "encrypt", "en");
  await page.getByRole("button", { name: "Post-quantum public key", exact: true }).click();
  await page.getByRole("button", { name: "Generate PQBox key pair" }).click();
  const pub = await page.getByRole("textbox", { name: "Public key (Base64)" }).inputValue();
  const privateKey = await page.getByLabel("Private key (Base64)", { exact: true }).inputValue();
  expect(pub.length).toBeGreaterThan(1000);
  expect(privateKey.length).toBeGreaterThan(100);
  await page.getByRole("textbox", { name: "Text to encrypt" }).fill("PQBox test — hello 👋");
  await page.getByRole("button", { name: "Encrypt", exact: true }).last().click();
  const encrypted = page.getByRole("textbox", { name: "PQBox ciphertext (Base64)" });
  await expect(encrypted).toHaveValue(/^UFFC/);
  const ciphertext = await encrypted.inputValue();
  await page.getByRole("button", { name: "Decrypt", exact: true }).click();
  await page.getByRole("textbox", { name: "PQBox ciphertext (Base64)" }).fill(ciphertext);
  await page.getByRole("button", { name: "Decrypt", exact: true }).last().click();
  await expect(page.getByRole("textbox", { name: "Decrypted text" })).toHaveValue(
    "PQBox test — hello 👋",
  );
  const storage = await page.evaluate(() =>
    JSON.stringify({
      local: { ...localStorage },
      session: { ...sessionStorage },
      url: location.href,
    }),
  );
  expect(storage).not.toContain(privateKey);
  expect(storage).not.toContain("PQBox test — hello");
});
