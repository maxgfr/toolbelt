/** The home page: favorites, recent tools, then every tool by category, filtered by the search box. */
import { useSignal } from "@preact/signals";
import { fmt, pick as pickLang, tr } from "../i18n";
import { S } from "../i18n/strings";
import { CATEGORIES, findTool, searchTools, TOOLS } from "../tools/registry";
import type { ToolMeta } from "../tools/types";
import { clearRecents, favorites, recents, removeRecent, toggleFavorite } from "./state";
import { Icon, toast } from "./ui";

export function ToolCard({ tool, onRemove }: { tool: ToolMeta; onRemove?: () => void }) {
  const fav = favorites.value.includes(tool.id);
  return (
    <div class={`card ${onRemove ? "removable" : ""}`}>
      <a class="card-link" href={`#/${tool.id}`}>
        <span class="card-icon">
          <Icon d={tool.icon} size={20} />
        </span>
        <span class="card-text">
          <strong>{tr(tool.title)}</strong>
          <span>{tr(tool.desc)}</span>
        </span>
      </a>
      <button
        type="button"
        class={`card-fav ${fav ? "on" : ""}`}
        aria-pressed={fav}
        aria-label={tr(fav ? S.removeFavorite : S.addFavorite)}
        title={tr(fav ? S.removeFavorite : S.addFavorite)}
        onClick={() => {
          if (!toggleFavorite(tool.id)) toast(tr(S.notStored), "error");
        }}
      >
        <Icon name="star" size={16} class={fav ? "filled" : ""} />
      </button>
      {onRemove && (
        <button
          type="button"
          class="card-remove"
          aria-label={`${tr(S.removeRecent)}: ${tr(tool.title)}`}
          title={tr(S.removeRecent)}
          onClick={onRemove}
        >
          <Icon name="close" size={15} />
        </button>
      )}
    </div>
  );
}

function Grid({ tools, onRemove }: { tools: ToolMeta[]; onRemove?: (id: string) => void }) {
  return (
    <div class="cards">
      {tools.map((t) => (
        <ToolCard key={t.id} tool={t} {...(onRemove ? { onRemove: () => onRemove(t.id) } : {})} />
      ))}
    </div>
  );
}

function pick(ids: string[]): ToolMeta[] {
  return ids.map(findTool).filter((t): t is ToolMeta => !!t);
}

export function Home() {
  const q = useSignal("");
  const query = q.value.trim();
  const favs = pick(favorites.value);
  const recent = pick(recents.value).filter((t) => !favorites.value.includes(t.id));

  return (
    <main class="home">
      <section class="hero">
        <h1>{tr(S.tagline)}</h1>
        <div class="home-search">
          <Icon name="search" />
          <input
            class="input"
            type="search"
            placeholder={tr(S.search)}
            aria-label={tr(S.search)}
            value={q.value}
            // biome-ignore lint/a11y/noAutofocus: the search is the page's main action
            autoFocus
            onInput={(e) => {
              q.value = (e.currentTarget as HTMLInputElement).value;
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                const first = searchTools(query)[0];
                if (first) location.hash = `#/${first.id}`;
              }
            }}
          />
          <span class="muted small">
            {fmt(TOOLS.length)} {tr(S.tools)}
          </span>
        </div>
        {!query && (
          <nav class="cat-chips" aria-label={tr(S.categories)}>
            {CATEGORIES.filter((c) => c.tools.length).map((c) => (
              <button
                type="button"
                key={c.id}
                class="cat-chip"
                onClick={() =>
                  document.getElementById(`cat-${c.id}`)?.scrollIntoView({ behavior: "smooth" })
                }
              >
                {tr(c.title)} <span class="count">{c.tools.length}</span>
              </button>
            ))}
          </nav>
        )}
      </section>

      {query ? (
        <section class="home-section">
          {searchTools(query).length ? (
            <Grid tools={searchTools(query)} />
          ) : (
            <p class="muted">{tr(S.noResult)}</p>
          )}
        </section>
      ) : (
        <>
          {favs.length > 0 && (
            <section class="home-section">
              <h2>{tr(S.favorites)}</h2>
              <Grid tools={favs} />
            </section>
          )}
          {recent.length > 0 && (
            <section class="home-section">
              <h2>
                {tr(S.recent)}
                <button type="button" class="section-clear" onClick={clearRecents}>
                  {tr(S.clearRecents)}
                </button>
              </h2>
              <Grid tools={recent.slice(0, 4)} onRemove={removeRecent} />
            </section>
          )}
          {CATEGORIES.filter((c) => c.tools.length).map((c) => (
            <section class="home-section" key={c.id} id={`cat-${c.id}`}>
              <h2>
                {tr(c.title)} <span class="count">{c.tools.length}</span>
              </h2>
              <Grid tools={c.tools} />
            </section>
          ))}
        </>
      )}
      <p class="privacy muted small">
        {tr(S.privacy)}{" "}
        <a href={pickLang({ en: "./about/", fr: "./about/fr/", de: "./about/" })}>{tr(S.about)}</a>
      </p>
    </main>
  );
}
