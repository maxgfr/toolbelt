# toolbelt — notes for contributors and agents

Bun + TypeScript + Preact (signals). Static site on GitHub Pages under `/toolbelt/`. No server,
no network request at all (CSP `connect-src 'self'`), works offline (service worker).

## Commands

- `bun run dev` — rebuild on change, serve on http://localhost:5173/toolbelt/
- `bun run typecheck` · `bun run lint` (Biome) · `bun run format` · `bun run test` · `bun run build`
- `bun run test:e2e` — Playwright: opens every tool in English and French

## Adding a tool

1. `src/tools/<category>/<id>/logic.ts` — pure functions, no DOM, no Preact. Everything that can
   be wrong goes here.
2. `src/tools/<category>/<id>/logic.test.ts` — `bun:test` tests for that logic (edge cases:
   empty input, invalid input, Unicode).
3. `src/tools/<category>/<id>/View.tsx` — `export default function X()`, the interface only.
4. An entry in `src/tools/<category>/index.ts` (`ToolMeta`: id, icon path, title/desc in EN and
   FR, keywords in both languages, `load: () => import("./<id>/View")`).
5. Styles, if the shared classes are not enough, in `src/tools/<category>/styles.css`, prefixed
   with the tool id.
6. A CLI command in `cli/commands/<category>.ts` (name = tool id) that imports the tool's
   `logic.ts` lazily, with tests in `cli/commands/<category>.test.ts`; tools that need a DOM,
   canvas, camera, microphone or audio are declared `browserOnly` (the command prints the link).
   Then `bun run skill` regenerates `skills/toolbelt/` (CI fails if it is stale).

## CLI and agent skill

`cli/` is an offline CLI over the tools' logic (`bun cli/main.ts <command>`), bundled by
`scripts/build-skill.ts` into `skills/toolbelt/scripts/toolbelt.mjs` (one dependency-free Node
script, committed) with `skills/toolbelt/references/commands.md` generated from the command
registry. `toolbelt link <tool> --set key=value` builds share links; the keys come from the views'
`useToolState` calls (`cli/gen/state-keys.ts`, generated).

Categories: `text`, `encode` (encoding & crypto), `data` (data & formats), `convert` (time &
numbers), `web` (web & dev), `design` (CSS & design), `image` (images), `calc` (everyday
calculators), `life` (timers, chance & devices).

## Conventions

- **Strings**: every visible string is in English, French and German. Declare them at the top
  of the view: `const T = { label: l("English", "Français", "Deutsch") }` and render with
  `tr(T.label)`. Objects typed `L10n` carry `{ en, fr, de }`. Never hardcode English in JSX.
- **Formatting**: numbers with `fmt()`, and anything else locale-aware (dates, `Intl.*`,
  `toLocaleString`) with `locale()` from `src/i18n` — never `lang.value === "fr" ? … : …`.
  Per-language data (word lists, alphabets, examples) with `pick({ en, fr, de })`.
- **Language**: the UI follows the browser's first language among en/fr/de (English otherwise);
  only a choice in the header list is stored.
- **State**: `useToolState(key, initial, { persist?, share? })` from `src/app/state.ts` instead
  of `useState` for anything the user typed or chose: it survives reloads and goes into share
  links. Use `{ persist: false, share: false }` for secrets (passwords, keys, HMAC secrets).
  Values over `MAX_PERSISTED` (50 000 JSON chars) are not remembered — the origin's localStorage
  is shared with other maxgfr.github.io sites — and the tool page says so.
  A shared link's values are stored at the first change only; what they hide, and what a reset
  removed, can be put back from the note above the tool (`aside`).
  Derive outputs with `useComputed`.
- **Shared UI** (`src/app/ui.tsx`): `TextBox` (label, open/drop file, copy, download, clear),
  `Output` (one value + copy), `Stats`, `Segmented`, `Toggle`, `Field`, `Panel`, `FileDrop`,
  `Button`, `CopyButton`, `ErrorNote`, `toast`, `downloadText`, `downloadBlob`.
  `src/app/kit.tsx`: `Select`, `NumberField` (clamped, optional unit suffix), `Badge`
  (ok/bad/warn/info), `useAsync` (latest-answer-wins async results).
  Layout classes: `stack`, `row`, `spacer`, `grid-2`, `grid-3`, `input` (inputs, selects),
  `table` in `table-wrap`, `panel`, `mono`, `muted`, `small`.
  Colors only through the CSS variables in `src/styles/app.css` (they handle dark mode).
- **Errors**: invalid input shows a message (`ErrorNote`, or `TextBox` `invalid` + `note`), never
  throws out of a render.
- **Heavy libraries** are imported from the tool's own files only, so they land in that tool's
  chunk. No network access: anything a tool needs is bundled.
- No `dangerouslySetInnerHTML` (lint error). For sanitized HTML, set `innerHTML` on a ref after
  DOMPurify.
- Biome formatting (double quotes, semicolons, 100 columns); run `bun run format`.
