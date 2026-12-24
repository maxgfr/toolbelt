/**
 * Tool state. `useToolState(key, initial)` is a signal that:
 *  - is remembered in localStorage per tool (unless `persist: false`, for secrets),
 *  - goes into the share link (unless `share: false`),
 *  - starts from a shared link's value when the tool is opened from one. The link's values are
 *    stored at the first change only, and the ones they take the place of can be put back.
 *
 * All the tools share one localStorage quota of a few MB: a value larger than
 * `MAX_PERSISTED` is not remembered (a pasted log must not crowd out the other tools),
 * and the tool page says so, as it does when the browser refuses a write.
 */
import { type Signal, signal } from "@preact/signals";
import { useMemo } from "preact/hooks";

export type Json = string | number | boolean | null | Json[] | { [k: string]: Json };

interface Entry {
  sig: Signal<Json>;
  initial: Json;
  share: boolean;
  /** See `StateOptions.link`. */
  link?: (() => Json) | undefined;
  /** Stores the value now (absent when the value is not persisted). */
  write?: (() => void) | undefined;
}

/** Values that a shared link or a reset took the place of, for the tool page to offer back. */
export interface Aside {
  why: "link" | "reset";
  values: Record<string, Json>;
}
export const aside = signal<Aside | null>(null);

/** Longest JSON value remembered per input, in characters (about 100 KB of UTF-16). */
export const MAX_PERSISTED = 50_000;

/** Why some input of the open tool will not survive a reload, or null when all of it will. */
export const notRemembered = signal<"large" | "refused" | null>(null);
const failing = new Map<string, "large" | "refused">();

function setFailing(key: string, why: "large" | "refused" | null): void {
  if (why) failing.set(key, why);
  else failing.delete(key);
  notRemembered.value = failing.size
    ? [...failing.values()].includes("refused")
      ? "refused"
      : "large"
    : null;
}

/** What to do with a changed value: drop the stored copy, store `json`, or skip a too-large one. */
export function persistPlan(
  v: Json,
  initial: Json,
): { kind: "remove" } | { kind: "set"; json: string } | { kind: "large" } {
  const json = JSON.stringify(v);
  if (json === JSON.stringify(initial)) return { kind: "remove" };
  return json.length > MAX_PERSISTED ? { kind: "large" } : { kind: "set", json };
}

let current = "";
const live = new Map<string, Entry>();
/** The user's own values behind the ones of the open link. */
let hidden: Record<string, Json> = {};
/** What the open tool starts from instead of the storage: a link, or values being put back. */
let pending: { from: "link" | "aside"; values: Record<string, Json> } | null = null;
/** Set while the tool shows a link that nobody changed yet: nothing is stored until then. */
let onLinkChanged: (() => void) | null = null;
/** Writes waiting for their debounce; flushed when the page is hidden or closed. */
const unsaved = new Set<() => void>();

function flush(): void {
  for (const write of [...unsaved]) write();
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });
}

/**
 * Called by the shell when a tool page mounts. `onChanged` is called when the values of a shared
 * link are changed for the first time: from then on they are the tool's own, and stored.
 */
export function beginTool(
  id: string,
  shared: Record<string, Json> | null,
  onChanged: () => void = () => {},
): void {
  current = id;
  live.clear();
  pending = shared && { from: "link", values: shared };
  onLinkChanged = shared && onChanged;
  failing.clear();
  notRemembered.value = null;
  aside.value = null;
  hidden = {};
}

/**
 * The link's values become the tool's own: all of them are stored, once. What a link never holds
 * (a history) is stored by its own changes only: this copy may be older than another tab's.
 */
function keepLink(): void {
  const changed = onLinkChanged;
  if (!changed) return;
  onLinkChanged = null;
  for (const e of live.values()) if (e.share) e.write?.();
  pending = null;
  changed();
}

/** Remembers what a link hides, and offers it back when it is something the user had set. */
function setAside(values: Record<string, Json>, key: string, own: Json, offer: boolean): void {
  values[key] = own;
  // Not while the tool renders.
  if (offer)
    queueMicrotask(() => {
      if (hidden === values && !aside.peek()) aside.value = { why: "link", values };
    });
}

/** True when a stored or shared value has the JSON type the tool expects. */
export function sameKind(v: Json | undefined, initial: Json): v is Json {
  if (v === undefined) return false;
  if (initial === null) return true;
  return v !== null && typeof v === typeof initial && Array.isArray(v) === Array.isArray(initial);
}

function storageKey(tool: string, key: string): string {
  return `toolbelt:${tool}:${key}`;
}

function readStored(tool: string, key: string): Json | undefined {
  try {
    const raw = localStorage.getItem(storageKey(tool, key));
    return raw == null ? undefined : (JSON.parse(raw) as Json);
  } catch {
    return undefined;
  }
}

export interface StateOptions {
  /** Keep in localStorage (default true). Set false for passwords, keys, secrets. */
  persist?: boolean;
  /** Include in share links (default true). */
  share?: boolean;
  /**
   * What a share link says while the value is the default one. For a default that stands for
   * something the reader's own language would change: left out, they would see another result.
   */
  link?: () => Json;
}

export function useToolState(key: string, initial: string, opts?: StateOptions): Signal<string>;
export function useToolState(key: string, initial: number, opts?: StateOptions): Signal<number>;
export function useToolState(key: string, initial: boolean, opts?: StateOptions): Signal<boolean>;
export function useToolState<T extends Json>(
  key: string,
  initial: T,
  opts?: StateOptions,
): Signal<T>;
export function useToolState<T extends Json>(
  key: string,
  initial: T,
  opts: StateOptions = {},
): Signal<T> {
  const tool = current;
  const state = useMemo(() => {
    const persist = opts.persist ?? true;
    const share = opts.share ?? true;
    const stored = persist ? readStored(tool, key) : undefined;
    const own: Json = sameKind(stored, initial) ? stored : initial;
    const from = pending?.from;
    const given = pending && Object.hasOwn(pending.values, key) ? pending.values[key] : undefined;
    let start = own;
    if (from === "aside" && given !== undefined) start = given;
    if (from === "link" && share) {
      // A link leaves out the defaults: what it does not say is a default, not the user's value.
      start = sameKind(given, initial) ? given : initial;
      if (persist)
        setAside(
          hidden,
          key,
          own,
          own !== initial && JSON.stringify(own) !== JSON.stringify(start),
        );
    }
    const sig = signal<Json>(start);
    let write: (() => void) | undefined;
    if (persist) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const store = () => {
        clearTimeout(timer);
        unsaved.delete(store);
        const plan = persistPlan(sig.peek(), initial);
        const mine = tool === current;
        try {
          // A too-large value also drops the stored one: a reload must not bring back an older input.
          if (plan.kind === "set") localStorage.setItem(storageKey(tool, key), plan.json);
          else localStorage.removeItem(storageKey(tool, key));
          if (mine) setFailing(key, plan.kind === "large" ? "large" : null);
        } catch {
          if (mine) setFailing(key, plan.kind === "set" ? "refused" : null);
        }
      };
      write = store;
      let mounting = from !== "aside";
      sig.subscribe(() => {
        if (mounting) {
          mounting = false;
          return;
        }
        if (tool === current) keepLink();
        clearTimeout(timer);
        timer = setTimeout(store, 250);
        unsaved.add(store);
      });
    } else {
      // A value that is no longer remembered must not stay behind from an earlier version.
      try {
        localStorage.removeItem(storageKey(tool, key));
      } catch {}
    }
    live.set(key, { sig, initial, share, write });
    return sig as Signal<T>;
  }, []);
  // At every render: what the default stands for may depend on the tool's other values.
  const entry = live.get(key);
  if (entry) entry.link = opts.link;
  return state;
}

/** The shareable part of the open tool's state: what the defaults of any reader would not say. */
export function snapshot(): Record<string, Json> {
  const out: Record<string, Json> = {};
  for (const [k, e] of live) {
    if (!e.share) continue;
    if (JSON.stringify(e.sig.value) !== JSON.stringify(e.initial)) out[k] = e.sig.value;
    else if (e.link) out[k] = e.link();
  }
  return out;
}

/**
 * Puts every value of the open tool back to its default, in the storage too: the shell then
 * mounts the tool again. What was there is set aside; when a link's values already hide some, it
 * is those, with the fields that a link never holds (a history).
 */
export function resetTool(): void {
  keepLink();
  const before: Record<string, Json> = {};
  const unshared: Record<string, Json> = {};
  let differs = false;
  for (const [k, e] of live) {
    const v = e.sig.peek();
    before[k] = v;
    if (!e.share) unshared[k] = v;
    if (JSON.stringify(v) !== JSON.stringify(e.initial)) differs = true;
    e.sig.value = e.initial;
    e.write?.();
  }
  const hiddenByLink = aside.peek();
  beginTool(current, null);
  if (hiddenByLink?.why === "link")
    aside.value = { why: "link", values: { ...unshared, ...hiddenByLink.values } };
  else if (differs) aside.value = { why: "reset", values: before };
}

/** Starts the open tool again from the values that were set aside. */
export function putBack(): void {
  const values = aside.peek()?.values;
  if (!values) return;
  keepLink();
  flush();
  beginTool(current, null);
  pending = { from: "aside", values };
}

export const favorites = signal<string[]>(readList("toolbelt:favorites"));
export const recents = signal<string[]>(readList("toolbelt:recents"));

function readList(k: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(k) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/**
 * Takes the lists another tab saved: each write here is of the whole list, and would drop what
 * was added there.
 */
export function followOtherTabs(target: EventTarget): void {
  target.addEventListener("storage", (e) => {
    const { key } = e as StorageEvent;
    if (key === "toolbelt:favorites") favorites.value = readList(key);
    else if (key === "toolbelt:recents") recents.value = readList(key);
  });
}
if (typeof window !== "undefined") followOtherTabs(window);

/** False when the browser refused the write (storage full or blocked). */
function writeList(k: string, v: string[]): boolean {
  try {
    localStorage.setItem(k, JSON.stringify(v));
    return true;
  } catch {
    return false;
  }
}

/** False when the change could not be stored: it holds until the page reloads. */
export function toggleFavorite(id: string): boolean {
  const f = favorites.value;
  favorites.value = f.includes(id) ? f.filter((x) => x !== id) : [...f, id];
  return writeList("toolbelt:favorites", favorites.value);
}

export function removeRecent(id: string): void {
  recents.value = recents.value.filter((x) => x !== id);
  writeList("toolbelt:recents", recents.value);
}

export function clearRecents(): void {
  recents.value = [];
  writeList("toolbelt:recents", recents.value);
}

export function markRecent(id: string): void {
  recents.value = [id, ...recents.value.filter((x) => x !== id)].slice(0, 8);
  writeList("toolbelt:recents", recents.value);
}
