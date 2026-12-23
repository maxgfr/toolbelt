/** What a tool remembers: the reset button, shared links, stored values and updates. */
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { expect, type Page, test } from "@playwright/test";

const link = (values: unknown) => deflateRawSync(JSON.stringify(values)).toString("base64url");
const box = (page: Page) => page.locator("textarea").first();
const stored = (page: Page, key: string) =>
  page.evaluate((k) => localStorage.getItem(`toolbelt:${k}`), key);

/** Fills the first text box and waits until it is stored. */
async function type(page: Page, tool: string, text: string) {
  await page.goto(`./#/${tool}`);
  await box(page).fill(text);
  await expect.poll(() => stored(page, `${tool}:input`)).toBe(JSON.stringify(text));
}

test("the reset button empties a tool for good, and can be undone", async ({ page }) => {
  await type(page, "json", '{"mine":1}');
  await page.getByRole("button", { name: "Reset this tool" }).click();
  await expect(box(page)).toHaveValue("");
  await expect.poll(() => stored(page, "json:input")).toBeNull();

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(box(page)).toHaveValue('{"mine":1}');
  await expect.poll(() => stored(page, "json:input")).toBe('"{\\"mine\\":1}"');

  await page.getByRole("button", { name: "Reset this tool" }).click();
  await expect(box(page)).toHaveValue("");
  await page.waitForTimeout(400);
  await page.reload();
  await expect(box(page)).toHaveValue("");
});

test("reset and share wait until the tool they act on is there", async ({ page }) => {
  await type(page, "json", '{"mine":1}');
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.evaluate(() => {
    location.hash = "#/counter";
  });
  await expect(page.locator(".tool-body")).toContainText("Loading");
  // Until then they would reset, or share, the tool that was open before.
  await expect(page.getByRole("button", { name: "Reset this tool" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Copy a link with this input" })).toBeDisabled();
  release();
  await expect(box(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Reset this tool" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Copy a link with this input" })).toBeEnabled();
  expect(await stored(page, "json:input")).toBe('"{\\"mine\\":1}"');
});

test("opening a link does not replace what the tool remembered", async ({ page }) => {
  await type(page, "json", '{"mine":1}');
  await page.goto(`./#/json?s=${link({ input: '{"theirs":2}' })}`);
  await expect(box(page)).toHaveValue('{"theirs":2}');
  await page.waitForTimeout(400);
  expect(await stored(page, "json:input")).toBe('"{\\"mine\\":1}"');

  // A reload shows the link again, although the address no longer carries it.
  await expect(page).toHaveURL(/#\/json$/);
  await page.reload();
  await expect(box(page)).toHaveValue('{"theirs":2}');

  // The first change makes it the tool's own; the values it replaced can still be put back.
  await box(page).fill('{"theirs":3}');
  await expect.poll(() => stored(page, "json:input")).toBe('"{\\"theirs\\":3}"');
  await page.getByRole("button", { name: "Back to mine" }).click();
  await expect(box(page)).toHaveValue('{"mine":1}');
  await expect.poll(() => stored(page, "json:input")).toBe('"{\\"mine\\":1}"');
  await page.reload();
  await expect(box(page)).toHaveValue('{"mine":1}');
});

const HISTORY = '[{"expr":"1+1","value":2}]';

test("a changed link leaves alone what another tab stored and links do not hold", async ({
  page,
}) => {
  await page.goto(`./#/calculator?s=${link({ text: "6*7" })}`);
  await expect(box(page)).toHaveValue("6*7");
  // Another tab adds to the history meanwhile.
  await page.evaluate((h) => localStorage.setItem("toolbelt:calculator:history", h), HISTORY);
  await box(page).fill("6*8");
  await expect.poll(() => stored(page, "calculator:text")).toBe('"6*8"');
  await page.waitForTimeout(400);
  expect(await stored(page, "calculator:history")).toBe(HISTORY);
});

test("going back after resetting a link brings the history back too", async ({ page }) => {
  await page.goto("./#/");
  await page.evaluate((h) => {
    localStorage.setItem("toolbelt:calculator:text", '"9*9"');
    localStorage.setItem("toolbelt:calculator:history", h);
  }, HISTORY);
  await page.goto(`./#/calculator?s=${link({ text: "6*7" })}`);
  await expect(box(page)).toHaveValue("6*7");
  await page.getByRole("button", { name: "Reset this tool" }).click();
  await expect(box(page)).not.toHaveValue("6*7");
  await expect.poll(() => stored(page, "calculator:history")).toBeNull();
  await page.getByRole("button", { name: "Back to mine" }).click();
  await expect(box(page)).toHaveValue("9*9");
  await expect.poll(() => stored(page, "calculator:text")).toBe('"9*9"');
  await expect.poll(() => stored(page, "calculator:history")).toBe(HISTORY);
});

test("a link shows what its sender saw, not the options of whoever opens it", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("toolbelt:json:sort", "true"));
  await page.goto(`./#/json?s=${link({ input: '{"b":1,"a":2}' })}`);
  await expect(page.locator("textarea").nth(1)).toHaveValue('{\n  "b": 1,\n  "a": 2\n}');
});

test("a value of the wrong type in a link or in the storage is ignored", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`./#/json?s=${link({ input: 42 })}`);
  await expect(box(page)).toHaveValue("");
  await page.evaluate(() => localStorage.setItem("toolbelt:counter:text", '{"a":1}'));
  await page.goto("./#/counter");
  await expect(box(page)).toHaveValue("");
  await box(page).fill("one two");
  await expect.poll(() => stored(page, "counter:text")).toBe('"one two"');
  expect(errors).toEqual([]);
});

test("a cut link says so", async ({ page }) => {
  await page.goto(`./#/json?s=${link({ input: "a long enough text" }).slice(0, 12)}`);
  await expect(page.locator(".toast-error")).toContainText("could not be read");
});

test("a curl command, with its tokens, is not stored", async ({ page }) => {
  await page.goto("./#/curl-convert");
  await box(page).fill("curl https://api.example.com -H 'X-Key: sample'");
  await expect(page.locator("textarea").nth(1)).toHaveValue(/X-Key/);
  await page.waitForTimeout(400);
  expect(await stored(page, "curl-convert:cmd")).toBeNull();
});

test("a tool whose file is gone after an update reloads the page once", async ({ page }) => {
  await page.goto("./#/");
  await expect(page.locator(".tool-card, .card").first()).toBeVisible();
  let refused = 0;
  await page.route(/\.js$/, (route) => {
    if (refused) return route.continue();
    refused++;
    return route.fulfill({ status: 404, body: "" });
  });
  await page.evaluate(() => {
    location.hash = "#/json";
  });
  await expect(box(page)).toBeVisible();
  expect(refused).toBe(1);
});

test("closing the palette gives the focus back", async ({ page }) => {
  await page.goto("./#/json");
  await box(page).focus();
  await page.keyboard.press("Control+k");
  await expect(page.locator(".palette")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".palette")).toHaveCount(0);
  await expect(box(page)).toBeFocused();
});

test("a link to a calculation leaves the history out", async ({ page, context, baseURL }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: new URL(baseURL ?? "").origin,
  });
  await page.addInitScript(() =>
    localStorage.setItem("toolbelt:calculator:history", '[{"expr":"1+1","value":2}]'),
  );
  await page.goto("./#/calculator");
  await box(page).fill("6*7");
  await page.getByRole("button", { name: "Copy a link with this input" }).click();
  await expect(page.locator(".toast-success")).toBeVisible();
  const url = await page.evaluate(() => navigator.clipboard.readText());
  const s = new URLSearchParams(url.split("?")[1]).get("s") ?? "";
  expect(JSON.parse(inflateRawSync(Buffer.from(s, "base64url")).toString())).toEqual({
    text: "6*7",
  });
});

test.describe("on a phone", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 360, height: 740 } });
  test("fields are at least 16px, so that iOS does not zoom", async ({ page }) => {
    for (const tool of ["json", "regex", "calculator"]) {
      await page.goto(`./#/${tool}`);
      await expect(page.locator(".tool-body .input").first()).toBeVisible();
      const sizes = await page
        .locator(".tool-body .input")
        .evaluateAll((els) => els.map((e) => Number.parseFloat(getComputedStyle(e).fontSize)));
      expect(Math.min(...sizes), tool).toBeGreaterThanOrEqual(16);
    }
  });
  test("the small buttons of a table are large enough for a finger", async ({ page }) => {
    for (const [tool, button] of [
      ["ascii", ".ascii-char"],
      ["columns", ".segmented button"],
      [`columns?s=${link({ text: "a,b" })}`, ".columns-head"],
      ["css-units", ".css-units-pick"],
      ["jsonpath", ".jsonpath-chip"],
      ["loan", ".loan-toggle"],
      ["mime", ".mime-ext"],
      ["units", ".un-pick"],
    ] as const) {
      await page.goto(`./#/${tool}`);
      await expect(page.locator(button).first()).toBeVisible();
      const sizes = await page.locator(button).evaluateAll((els) =>
        els.map((e) => {
          const box = e.getBoundingClientRect();
          return Math.min(box.width, box.height);
        }),
      );
      expect(Math.min(...sizes), tool).toBeGreaterThanOrEqual(28);
    }
  });
});
