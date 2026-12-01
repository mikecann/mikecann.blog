import * as React from "react";
import { SearchHit, searchPosts } from "../utils/algolia";
import { SearchResult } from "./searchModal/SearchResult";
import { SearchModal } from "./searchModal/SearchModal";
import { Vertical } from "./utils/gls";

type State =
  | { kind: "searching" }
  | { kind: "results"; hits: SearchHit[] }
  | { kind: "redirecting"; url: string };

/** The last segment of the missing URL, which is usually the old post slug. */
const getSearchTerm = () => {
  const parts = window.location.pathname.split("/").filter(Boolean);
  const last = parts[parts.length - 1] ?? "";
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
};

/** What the 404 page shows: it looks for the post the missing URL was probably after. */
export const NotFound = () => {
  const [state, setState] = React.useState<State>({ kind: "searching" });
  const [searchVisible, setSearchVisible] = React.useState(false);

  React.useEffect(() => {
    const term = getSearchTerm();
    if (!term) {
      setState({ kind: "results", hits: [] });
      return;
    }

    let cancelled = false;
    const search = async () => {
      const hits = await searchPosts(term);
      const only = hits.length == 1 ? `/posts/${hits[0].slug}` : null;
      // A search index a deploy behind can still hold the missing post itself: going there would
      // reload this page forever, so list it instead
      const here = (() => {
        try {
          return decodeURIComponent(window.location.pathname).replace(/\/+$/, "");
        } catch {
          return window.location.pathname;
        }
      })();
      if (only && only != here) return { kind: "redirecting", url: only } as const;
      if (hits.length >= 1) return { kind: "results", hits } as const;
      // Nothing matched, suggest some posts instead.
      return { kind: "results", hits: await searchPosts("") } as const;
    };

    search()
      .then((next) => {
        if (!cancelled) setState(next);
      })
      .catch((error) => {
        console.error("Algolia search error", error);
        if (!cancelled) setState({ kind: "results", hits: [] });
      });

    return () => {
      cancelled = true;
    };
  }, []);

  React.useEffect(() => {
    if (state.kind == "redirecting") window.location.replace(state.url);
  }, [state]);

  const openSearch = (event: React.MouseEvent) => {
    event.preventDefault();
    setSearchVisible(true);
  };

  const render = () => {
    if (state.kind == "searching")
      return (
        <Vertical spacing={20}>
          <h1>Page Not Found</h1>
          <p>Searching for matches..</p>
        </Vertical>
      );

    if (state.kind == "redirecting")
      return (
        <Vertical spacing={20}>
          <h1>Page Moved</h1>
          <p>
            Loading page at its new location: <a href={state.url}>{state.url}</a>
          </p>
        </Vertical>
      );

    if (state.hits.length == 0)
      return (
        <Vertical spacing={20}>
          <h1>Page Not Found</h1>
          <p>It seems like that page has moved or doesnt exist.</p>
          <p>
            You can try{" "}
            <a href="#search" onClick={openSearch}>
              searching
            </a>{" "}
            for something else.
          </p>
        </Vertical>
      );

    return (
      <Vertical spacing={20}>
        <h1>Page Not Found</h1>
        <p>It seems like that page has moved, heres some similar posts:</p>
        <Vertical spacing={20}>
          {state.hits.map((hit) => (
            <SearchResult key={hit.slug} hit={hit} />
          ))}
        </Vertical>
      </Vertical>
    );
  };

  return (
    <>
      {render()}
      {searchVisible && <SearchModal onClose={() => setSearchVisible(false)} />}
    </>
  );
};
