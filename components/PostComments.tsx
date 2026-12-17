import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ConvexAuthProvider, useAuthActions } from "@convex-dev/auth/react";
import { useOauth, useSignInWithGoogle } from "@convex-dev/auth/methods/google/react";
import { useSignInWithGithub } from "@convex-dev/auth/methods/github/react";
import {
  ConvexReactClient,
  useConvexAuth,
  useMutation,
  usePaginatedQuery,
  useQuery,
} from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";
import { FaGithub } from "react-icons/fa";
import { FcGoogle } from "react-icons/fc";
import { api } from "../convex/_generated/api";
import { CONVEX_URL } from "../utils/convex";
import "./postComments.css";

type Comment = FunctionReturnType<typeof api.comments.listComments>["page"][number];
type Draft = { body: string; reply?: Pick<Comment, "_id" | "name"> };
type Request = "GitHub" | "Google" | "posting" | "leaving" | { removing: string };
const emptyDraft: Draft = { body: "" };
const pageSize = 40;

function getDraft(key: string): Draft {
  try {
    const draft = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (
      typeof draft?.body === "string" &&
      (!draft.reply ||
        (typeof draft.reply._id === "string" && typeof draft.reply.name === "string"))
    )
      return draft;
  } catch {
    /* Storage can be disabled. */
  }
  return emptyDraft;
}

function groupComments(comments: Comment[]) {
  const loaded = new Set(comments.map((c) => c._id));
  const roots: Comment[] = [];
  const replies = new Map<string, Comment[]>();
  for (const comment of comments) {
    if (!comment.parentId || !loaded.has(comment.parentId)) roots.push(comment);
    else {
      const group = replies.get(comment.parentId) ?? [];
      group.push(comment);
      replies.set(comment.parentId, group);
    }
  }
  return roots.map((root) => ({ root, replies: replies.get(root._id)?.reverse() ?? [] }));
}

function Discussion({ slug }: { slug: string }) {
  const key = "comment-draft:" + slug;
  const [draft, setDraft] = useState(() => getDraft(key));
  const [pending, setPending] = useState<Request | null>(null);
  const [error, setError] = useState("");
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const { isAuthenticated, isLoading } = useConvexAuth();
  const { signOut } = useAuthActions();
  const google = useSignInWithGoogle(api.admin.auth);
  const github = useSignInWithGithub(api.admin.auth);
  const { flowError } = useOauth();
  const viewer = useQuery(api.comments.findViewer, isAuthenticated ? {} : "skip");
  const createComment = useMutation(api.comments.createComment);
  const deleteComment = useMutation(api.comments.deleteComment);
  const { results, status, loadMore } = usePaginatedQuery(
    api.comments.listComments,
    { slug },
    { initialNumItems: pageSize },
  );
  const busy = pending !== null;

  useEffect(() => {
    function restorePage(event: PageTransitionEvent) {
      if (event.persisted) setPending(null);
    }
    window.addEventListener("pageshow", restorePage);
    return () => window.removeEventListener("pageshow", restorePage);
  }, []);

  function updateDraft(next: Draft) {
    setDraft(next);
    try {
      if (next.body || next.reply) sessionStorage.setItem(key, JSON.stringify(next));
      else sessionStorage.removeItem(key);
    } catch {
      /* Keep the current draft in memory. */
    }
  }

  async function startSignIn(provider: "GitHub" | "Google") {
    setError("");
    setPending(provider);
    try {
      if (draft.body || draft.reply) sessionStorage.setItem(key, JSON.stringify(draft));
    } catch {
      setError("Your browser can’t save this draft. Copy it before signing in.");
      setPending(null);
      return;
    }
    try {
      const method = provider === "Google" ? google : github;
      const result = await method.signIn({
        redirectTo: location.origin + location.pathname + "#comments",
      });
      if (result.status === "redirect") return;
    } catch {
      /* Offer another try below. */
    }
    setPending(null);
    setError("Couldn’t start sign-in. Please try again.");
  }

  async function runRequest(request: Exclude<Request, "GitHub" | "Google">) {
    if (busy) return;
    setError("");
    setPending(request);
    try {
      if (request === "posting") {
        await createComment({ slug, body: draft.body, replyToId: draft.reply?._id });
        updateDraft(emptyDraft);
      } else if (request === "leaving") {
        await signOut();
      } else {
        const comment = results.find((c) => c._id === request.removing);
        if (comment) await deleteComment({ id: comment._id });
        setConfirmId(null);
      }
    } catch (e) {
      setError(
        e instanceof ConvexError && typeof e.data === "string"
          ? e.data
          : "Something went wrong. Please try again.",
      );
    } finally {
      setPending(null);
    }
  }

  function renderComment(comment: Comment) {
    const date = new Date(comment.postedAt);
    const removing = typeof pending === "object" && pending?.removing === comment._id;
    return (
      <article key={comment._id} className={comment.parentId ? "response" : ""}>
        <div className="comment-by">
          <span aria-hidden="true">{Array.from(comment.name)[0]?.toUpperCase()}</span>
          <b>{comment.name}</b>
          {comment.isAuthor && <strong>Author</strong>}
          <time dateTime={date.toISOString()}>
            {date.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })}
          </time>
          {comment.source && (
            <a href={comment.source} target="_blank" rel="noreferrer">
              Original
            </a>
          )}
        </div>
        <p>
          {comment.replyTo && <b>@{comment.replyTo} </b>}
          {comment.body}
        </p>
        <div className="comment-actions">
          <button
            disabled={busy}
            onClick={() => {
              updateDraft({ ...draft, reply: { _id: comment._id, name: comment.name } });
              input.current?.focus();
              input.current?.scrollIntoView({ block: "center" });
            }}
          >
            Reply
          </button>
          {viewer?.isAdmin &&
            (confirmId === comment._id ? (
              <>
                <button disabled={busy} onClick={() => void runRequest({ removing: comment._id })}>
                  {removing ? "Removing…" : "Confirm removal"}
                </button>
                <button disabled={busy} onClick={() => setConfirmId(null)}>
                  Cancel
                </button>
              </>
            ) : (
              <button disabled={busy} onClick={() => setConfirmId(comment._id)}>
                Remove
              </button>
            ))}
        </div>
      </article>
    );
  }
  return (
    <>
      <h2>Comments {status === "Exhausted" && <small>{results.length}</small>}</h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (viewer && draft.body.trim()) void runRequest("posting");
        }}
      >
        {draft.reply && (
          <div className="comment-actions">
            Replying to {draft.reply.name}
            <button type="button" disabled={busy} onClick={() => updateDraft({ body: draft.body })}>
              Cancel reply
            </button>
          </div>
        )}
        <textarea
          ref={input}
          aria-label="Comment"
          placeholder={draft.reply ? "Write a reply…" : "Write a comment…"}
          maxLength={3000}
          required
          value={draft.body}
          disabled={busy}
          onChange={(event) => updateDraft({ ...draft, body: event.target.value })}
        />
        <div className="comment-actions">
          {isLoading || (isAuthenticated && viewer === undefined) ? (
            <small>Checking sign-in…</small>
          ) : !isAuthenticated ? (
            <>
              <small>Sign in to post</small>
              {(["GitHub", "Google"] as const).map((provider) => (
                <button
                  key={provider}
                  type="button"
                  className="provider"
                  disabled={busy}
                  onClick={() => void startSignIn(provider)}
                >
                  {provider === "GitHub" ? <FaGithub size={18} /> : <FcGoogle size={19} />}
                  {pending === provider ? "Signing in…" : provider}
                </button>
              ))}
            </>
          ) : (
            <>
              <small>{viewer?.name ?? "Sign in again to comment."}</small>
              <button type="button" disabled={busy} onClick={() => void runRequest("leaving")}>
                {pending === "leaving" ? "Signing out…" : "Sign out"}
              </button>
              <button
                type="submit"
                className="post"
                disabled={!viewer || busy || !draft.body.trim()}
              >
                {pending === "posting" ? "Posting…" : draft.reply ? "Post reply" : "Post comment"}
              </button>
            </>
          )}
        </div>
        {(error || (!isAuthenticated && flowError)) && (
          <p role="alert">{error || "Sign-in didn’t finish. Please try again."}</p>
        )}
      </form>
      {groupComments(results).map(({ root, replies }) => (
        <div key={root._id} className="conversation">
          {renderComment(root)}
          {replies.map(renderComment)}
        </div>
      ))}
      {status === "CanLoadMore" ? (
        <button onClick={() => loadMore(pageSize)}>Show older comments</button>
      ) : (
        status !== "Exhausted" && <small>Loading comments…</small>
      )}
    </>
  );
}

// During static rendering Astro only needs the heading. Initialize Auth when
// the reader scrolls here, including when OAuth brings them back to #comments.
const subscribeToHydration = () => () => {};
let client: ConvexReactClient | undefined;
export function PostComments({ slug }: { slug: string }) {
  const ready = useSyncExternalStore(
    subscribeToHydration,
    () => true,
    () => false,
  );
  if (!ready) return <h2>Comments</h2>;
  client ??= new ConvexReactClient(CONVEX_URL);
  return (
    <ConvexAuthProvider
      client={client}
      api={{ refreshSession: api.admin.auth.refreshSession, signOut: api.admin.auth.signOut }}
    >
      <Discussion slug={slug} />
    </ConvexAuthProvider>
  );
}
