/** A tool's page: header (title, favorite, share, reset), then the tool, loaded on demand. */
import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";
import { tr } from "../i18n";
import { S } from "../i18n/strings";
import { CATEGORIES, findTool } from "../tools/registry";
import type { ToolMeta } from "../tools/types";
import { clearShared } from "./router";
import { decodeShare, encodeShare, MAX_LINK } from "./share";
import {
  aside,
  beginTool,
  favorites,
  markRecent,
  notRemembered,
  putBack,
  resetTool,
  snapshot,
  toggleFavorite,
} from "./state";
import { Button, copyText, Icon, IconButton, toast } from "./ui";

const RETRIED = "toolbelt:retried";

/**
 * The code of a tool is loaded when it is opened, so a page left open across an update asks for a
 * file that is gone. One reload gets the new version; a second failure is a real one.
 */
function reloadOnce(id: string): boolean {
  try {
    if (!navigator.onLine || sessionStorage.getItem(RETRIED) === id) return false;
    sessionStorage.setItem(RETRIED, id);
  } catch {
    return false;
  }
  location.reload();
  return true;
}

type Loaded = { id: string; View: ComponentType } | { id: string; error: true };

export function ToolPage({ id, shared }: { id: string; shared: string | null }) {
  const tool = findTool(id);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [epoch, setEpoch] = useState(0);

  useEffect(() => {
    if (!tool) return;
    let live = true;
    setLoaded(null);
    markRecent(tool.id);
    document.title = `${tr(tool.title)} · toolbelt`;
    (async () => {
      const state = shared ? await decodeShare(shared) : null;
      try {
        const mod = await tool.load();
        if (!live) return;
        beginTool(tool.id, state, () => clearShared(tool.id));
        if (shared) clearShared(tool.id, state && shared);
        if (shared && !state) toast(tr(S.badLink), "error", 6000);
        setLoaded({ id: tool.id, View: mod.default });
        try {
          sessionStorage.removeItem(RETRIED);
        } catch {}
      } catch (err) {
        if (!live || reloadOnce(tool.id)) return;
        console.error(err);
        setLoaded({ id: tool.id, error: true });
      }
    })();
    return () => {
      live = false;
    };
  }, [tool, shared]);

  if (!tool)
    return (
      <main class="tool-page">
        <p class="muted">{tr(S.notFound)}</p>
        <a href="#/">{tr(S.home)}</a>
      </main>
    );

  // Until the tool is mounted, the live state is still the one of the tool before it.
  const ready = loaded?.id === tool.id && !("error" in loaded);

  return (
    <main class="tool-page">
      <ToolHeader
        tool={tool}
        ready={ready}
        onReset={() => {
          resetTool();
          setEpoch((e) => e + 1);
        }}
      />
      <div class="tool-body">
        <div class="aside" role="status">
          {aside.value && loaded?.id === tool.id && (
            <p class="aside-note">
              <span>{tr(aside.value.why === "link" ? S.asideLink : S.asideReset)}</span>
              <Button
                size="sm"
                onClick={() => {
                  putBack();
                  setEpoch((e) => e + 1);
                }}
              >
                {tr(aside.value.why === "link" ? S.asideLinkBack : S.asideResetBack)}
              </Button>
            </p>
          )}
        </div>
        {notRemembered.value && (
          <p class="error-note" role="status">
            {tr(notRemembered.value === "large" ? S.inputTooLarge : S.inputNotStored)}
          </p>
        )}
        {!loaded || loaded.id !== tool.id ? (
          <p class="muted">{tr(S.loading)}</p>
        ) : "error" in loaded ? (
          <p class="error-note">{tr(S.loadFailed)}</p>
        ) : (
          <loaded.View key={`${tool.id}-${epoch}`} />
        )}
      </div>
    </main>
  );
}

function ToolHeader({
  tool,
  ready,
  onReset,
}: {
  tool: ToolMeta;
  ready: boolean;
  onReset: () => void;
}) {
  const fav = favorites.value.includes(tool.id);
  const cat = CATEGORIES.find((c) => c.id === tool.category);
  return (
    <header class="tool-head">
      <span class="tool-icon">
        <Icon d={tool.icon} size={24} />
      </span>
      <div class="tool-titles">
        <nav class="crumbs small">
          <a href="#/">{tr(S.home)}</a>
          {cat && (
            <>
              <span aria-hidden="true"> / </span>
              <span class="crumb-cat">{tr(cat.title)}</span>
            </>
          )}
        </nav>
        <h1>{tr(tool.title)}</h1>
        <p class="muted">{tr(tool.desc)}</p>
      </div>
      <div class="tool-actions">
        <IconButton
          icon="star"
          class={fav ? "filled fav-on" : ""}
          label={tr(fav ? S.removeFavorite : S.addFavorite)}
          aria-pressed={fav}
          onClick={() => {
            if (!toggleFavorite(tool.id)) toast(tr(S.notStored), "error");
          }}
        />
        <IconButton icon="print" label={tr(S.print)} onClick={() => window.print()} />
        <IconButton icon="reset" label={tr(S.reset)} disabled={!ready} onClick={onReset} />
        <IconButton
          icon="link"
          label={tr(S.share)}
          disabled={!ready}
          onClick={async () => {
            const state = snapshot();
            const base = `${location.origin}${location.pathname}#/${tool.id}`;
            const url = Object.keys(state).length ? `${base}?s=${await encodeShare(state)}` : base;
            if (url.length > MAX_LINK) return toast(tr(S.shareTooLong), "error");
            if (await copyText(url)) toast(tr(S.shareCopied), "success");
            else toast(tr(S.copyFailed), "error");
          }}
        />
      </div>
    </header>
  );
}
