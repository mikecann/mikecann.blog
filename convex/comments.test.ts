import { convexTest } from "convex-test";
import type { EntryId } from "@convex-dev/rag";
import rateLimiterTest from "@convex-dev/rate-limiter/test";
import { afterEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

const adminEmail = "owner@example.org";
const google = (email: string, emailVerified = true) => ({
  name: "google" as const,
  accountId: "subject",
  profile: { id: "subject", name: "Reader", email, emailVerified },
});
const github = {
  name: "github" as const,
  accountId: "1",
  profile: { id: "1", login: "reader", email: adminEmail, emailVerified: true },
};
const comment = { slug: "first", body: "hello" };
const page = { slug: "first", paginationOpts: { numItems: 10, cursor: null } };
async function createFixture() {
  vi.stubEnv("BLOG_ADMIN_EMAILS", adminEmail);
  const t = convexTest(schema, modules);
  rateLimiterTest.register(t);
  for (const slug of ["first", "second"]) {
    await t.run((ctx) =>
      ctx.db.insert("blogPosts", { slug, title: slug, hash: slug, ragEntryId: "entry" as EntryId }),
    );
  }
  const login = async (provider: typeof github | ReturnType<typeof google>) => {
    const userId = await t.mutation(internal.admin.auth.createAccount, { provider });
    await t.mutation(internal.admin.auth.updateAccount, { provider, userId });
    return t.withIdentity({ subject: userId });
  };
  return { t, login };
}
afterEach(() => {
  vi.unstubAllEnvs();
});

test("only signed-in readers can post and public comments omit private account details", async () => {
  const { t, login } = await createFixture();
  await expect(t.mutation(api.comments.createComment, comment)).rejects.toThrow("Sign in");
  const reader = await login(github);
  const id = await reader.mutation(api.comments.createComment, comment);
  expect(await reader.query(api.comments.findViewer, {})).toEqual({
    name: "reader",
    isAdmin: false,
  });
  const other = await login(google("reader@example.org"));
  expect(await other.query(api.comments.findViewer, {})).toEqual({
    name: "Reader",
    isAdmin: false,
  });
  const unverified = await login(google(adminEmail, false));
  expect(await unverified.query(api.comments.findViewer, {})).toMatchObject({ isAdmin: false });
  for (const account of [reader, other, unverified]) {
    await expect(account.mutation(api.comments.deleteComment, { id })).rejects.toThrow("admin");
  }
  const admin = await login(google(adminEmail));
  await admin.mutation(api.comments.createComment, { ...comment, replyToId: id });
  const list = await t.query(api.comments.listComments, page);
  expect(list.page).toMatchObject([
    { name: "Mike Cann", isAuthor: true, parentId: id },
    { name: "reader", isAuthor: false },
  ]);
  expect(JSON.stringify(list)).not.toContain("@example.org");
  expect(list.page[0]).not.toHaveProperty("author");
  await admin.mutation(api.comments.deleteComment, { id });
  expect((await t.query(api.comments.listComments, page)).page).toHaveLength(1);
});
test("replies stay on one post and one level, and writes have limits", async () => {
  const { login } = await createFixture();
  const reader = await login(github);
  const post = (
    body: string,
    slug = "first",
    replyToId?: import("./_generated/dataModel").Id<"comments">,
  ) => reader.mutation(api.comments.createComment, { body, slug, replyToId });
  const root = await post("hello");
  await expect(post(" ", "first")).rejects.toThrow("characters");
  await expect(post("x".repeat(3001))).rejects.toThrow("characters");
  await expect(post("hi", "missing")).rejects.toThrow("unavailable");
  await expect(post("hi", "second", root)).rejects.toThrow("unavailable");
  const child = await post("one", "first", root);
  await post("two", "first", child);
  expect((await reader.query(api.comments.listComments, page)).page[0].parentId).toBe(root);
  await post("three");
  await post("four");
  await expect(post("five")).rejects.toThrow("wait");
});
test("replaying the archive doesn't duplicate comments", async () => {
  const { t } = await createFixture();
  const rows = [{ ...comment, issue: 123, githubCommentId: "42", name: "Reader", postedAt: 10 }];
  expect(await t.mutation(internal.comments.importComments, { rows })).toBe(1);
  expect(await t.mutation(internal.comments.importComments, { rows })).toBe(0);
  expect((await t.query(api.comments.listComments, page)).page[0].source).toContain(
    "123#issuecomment-42",
  );
});
