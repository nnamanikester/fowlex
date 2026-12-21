import mongoose from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DELETE, GET as GET_ONE, PATCH } from "./help/[id]/route";
import { GET as IMAGE } from "./help/images/[id]/route";
import { POST as UPLOAD } from "./help/images/route";
import { POST as ORDER } from "./help/order/route";
import { GET, POST } from "./help/route";
import { POST as STATUS } from "./help/[id]/status/route";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { slugify } from "@/lib/help/admin";
import { guideBySlug, publishedGuides } from "@/lib/help/service";
import { searchGuides } from "@/lib/help/search";
import { AdminAuditModel } from "@/models/admin-audit";
import { HelpArticleModel } from "@/models/help-article";
import { makePlatformUser } from "@/test/admin";
import { setupTestDb } from "@/test/db";
import { realFile } from "@/test/files";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () => new Headers({ host: "admin.fowlex.com" }),
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(() => jar.clear());

async function signInAs(role: AdminRole) {
  const user = await makePlatformUser({ role, email: `${role}@fowlex.com`, name: "Sade Support" });
  jar.set(
    ADMIN_COOKIE,
    await signAdminSession({
      adminId: user.id,
      sessionVersion: user.sessionVersion,
      authTime: Math.floor(Date.now() / 1000),
    }),
  );
}

const url = (path: string) => `https://admin.fowlex.com/api${path}`;
const send = (method: string, path: string, body?: unknown) =>
  new Request(url(path), { method, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = <T extends Record<string, string>>(params: T) => ({ params: Promise.resolve(params) });

const GUIDE = {
  title: "Feed and stock",
  summary: "Keep the store right.",
  category: "stock",
  body: "1. Open **Inventory**.\n2. Tap **Receive stock**.",
  keywords: ["Bags", "sacks", "bags", " "],
  pages: ["/inventory"],
  roles: [],
};

async function create(fields: Record<string, unknown> = {}) {
  const res = await POST(send("POST", "/help", { ...GUIDE, ...fields }));
  expect(res.status).toBe(201);
  return (await res.json()).article as { id: string; slug: string; status: string; order: number };
}
const publish = (id: string, status = "published") =>
  STATUS(send("POST", `/help/${id}/status`, { status }), ctx({ id }));
const owner = { role: "owner" as const, accountId: String(new mongoose.Types.ObjectId()) };

describe("the console's help centre", () => {
  it("is for staff with help.edit: support and super admins", async () => {
    await signInAs("billing");
    expect((await GET(send("GET", "/help"))).status).toBe(403);
    expect((await POST(send("POST", "/help", GUIDE))).status).toBe(403);
    jar.clear();
    expect((await GET(send("GET", "/help"))).status).toBe(401);
    await signInAs("support");
    expect((await GET(send("GET", "/help"))).status).toBe(200);
  });

  it("an article edited in the console shows the change in the app at once (the plan's check)", async () => {
    await signInAs("support");
    const draft = await create();
    expect(draft).toMatchObject({ slug: "feed-and-stock", status: "draft", order: 1 });
    // A draft isn't in the app.
    expect(await guideBySlug(owner, "feed-and-stock")).toBeNull();

    expect((await publish(draft.id)).status).toBe(200);
    expect((await guideBySlug(owner, "feed-and-stock"))!.body).toContain("Receive stock");

    const edited = await PATCH(
      send("PATCH", `/help/${draft.id}`, { ...GUIDE, body: "1. Open **Inventory**.\n2. Tap **Buy feed**." }),
      ctx({ id: draft.id }),
    );
    expect(edited.status).toBe(200);
    expect((await edited.json()).article).toMatchObject({ status: "published", updatedByName: "Sade Support" });
    // The app reads it fresh: the very next read has the change, and search finds it.
    const shown = await guideBySlug(owner, "feed-and-stock");
    expect(shown!.body).toContain("Buy feed");
    expect(searchGuides(await publishedGuides(owner), "feed").map((h) => h.guide.slug)).toEqual(["feed-and-stock"]);

    // Made a draft again: gone from the app at once.
    expect((await publish(draft.id, "draft")).status).toBe(200);
    expect(await guideBySlug(owner, "feed-and-stock")).toBeNull();

    const audit = await AdminAuditModel.find({ action: "help.edit" }).sort({ at: 1, _id: 1 }).lean();
    expect(audit.map((a) => a.kind)).toEqual(["create", "publish", "edit", "unpublish"]);
    expect(audit[2].after).toMatchObject({ slug: "feed-and-stock", bodyChanged: true });
    expect(audit.every((a) => a.adminName === "Sade Support")).toBe(true);
  });

  it("lists and opens every guide, drafts too, keeping keywords tidy", async () => {
    await signInAs("super_admin");
    const a = await create();
    await create({ title: "Count the store", category: "stock" });
    await create({ title: "Book a batch", category: "getting-started", popular: true });
    const listed = await (await GET(send("GET", "/help"))).json();
    expect(listed).toMatchObject({ total: 3, page: 1, size: 50, counts: { all: 3, published: 0, draft: 3 } });
    const articles = listed.rows;
    expect(articles.map((x: { slug: string }) => x.slug)).toEqual([
      "book-a-batch",
      "feed-and-stock",
      "count-the-store",
    ]);
    expect(articles[0].popular).toBe(true);
    const one = await (await GET_ONE(send("GET", `/help/${a.id}`), ctx({ id: a.id }))).json();
    expect(one.article).toMatchObject({
      keywords: ["bags", "sacks"],
      pages: ["/inventory"],
      helpful: { yes: 0, no: 0 },
    });
    expect((await GET_ONE(send("GET", "/help/x"), ctx({ id: "x" }))).status).toBe(404);
    const missing = String(new mongoose.Types.ObjectId());
    expect((await GET_ONE(send("GET", `/help/${missing}`), ctx({ id: missing }))).status).toBe(404);
  });

  it.each([
    [{ title: "  " }, "title"],
    [{ title: "x".repeat(121) }, "title"],
    [{ slug: "!!!" }, "slug"],
    [{ slug: "contact" }, "slug"],
    [{ summary: "x".repeat(201) }, "summary"],
    [{ category: "cooking" }, "category"],
    [{ body: "x".repeat(20_001) }, "body"],
    [{ keywords: ["x".repeat(41)] }, "keywords"],
    [{ pages: ["/nowhere"] }, "pages"],
    [{ roles: ["customer"] }, "roles"],
    [{ order: 1.5 }, "order"],
  ])("refuses %o", async (fields, field) => {
    await signInAs("support");
    const res = await POST(send("POST", "/help", { ...GUIDE, ...fields }));
    expect(res.status).toBe(400);
    expect((await res.json()).error.field).toBe(field);
  });

  it("keeps addresses unique, and makes them from what's typed", async () => {
    await signInAs("support");
    expect(slugify("Book a batch — fast!")).toBe("book-a-batch-fast");
    const first = await create({ slug: "Feed & Stock" });
    expect(first.slug).toBe("feed-stock");
    const again = await POST(send("POST", "/help", { ...GUIDE, slug: "feed-stock" }));
    expect(again.status).toBe(409);
    const other = await create({ title: "Other" });
    const clash = await PATCH(
      send("PATCH", `/help/${other.id}`, { ...GUIDE, slug: "feed-stock" }),
      ctx({ id: other.id }),
    );
    expect(clash.status).toBe(409);
    expect((await clash.json()).error.field).toBe("slug");
    // Saving a body empty of steps is fine for a draft, but it can't be published.
    const empty = await create({ title: "Empty", body: "" });
    const refused = await publish(empty.id);
    expect(refused.status).toBe(400);
    expect((await publish(empty.id, "maybe")).status).toBe(400);
    // Publishing what's published changes nothing and logs nothing.
    await publish(first.id);
    await publish(first.id);
    expect(await AdminAuditModel.countDocuments({ kind: "publish" })).toBe(1);
  });

  it("puts a topic's guides in order, listing each once", async () => {
    await signInAs("support");
    const a = await create({ title: "A" });
    const b = await create({ title: "B" });
    const c = await create({ title: "C" });
    expect([a.order, b.order, c.order]).toEqual([1, 2, 3]);
    const res = await ORDER(send("POST", "/help/order", { category: "stock", ids: [c.id, a.id, b.id] }));
    expect(res.status).toBe(204);
    const titles = async () =>
      (await (await GET(send("GET", "/help?category=stock"))).json()).rows.map((x: { title: string }) => x.title);
    expect(await titles()).toEqual(["C", "A", "B"]);
    // One place up or down; at either end it stays.
    expect((await ORDER(send("POST", "/help/order", { id: b.id, by: -1 }))).status).toBe(204);
    expect(await titles()).toEqual(["C", "B", "A"]);
    expect((await ORDER(send("POST", "/help/order", { id: c.id, by: -1 }))).status).toBe(204);
    expect((await ORDER(send("POST", "/help/order", { id: a.id, by: 1 }))).status).toBe(204);
    expect(await titles()).toEqual(["C", "B", "A"]);
    expect((await ORDER(send("POST", "/help/order", { id: a.id, by: 2 }))).status).toBe(400);
    expect((await ORDER(send("POST", "/help/order", { id: "nope", by: 1 }))).status).toBe(404);
    for (const ids of [
      [a.id, b.id],
      [a.id, a.id, b.id],
      [a.id, b.id, "x"],
    ]) {
      const bad = await ORDER(send("POST", "/help/order", { category: "stock", ids }));
      expect(bad.status).toBe(400);
    }
    expect((await ORDER(send("POST", "/help/order", { category: "nope", ids: [] }))).status).toBe(400);
    expect(await AdminAuditModel.countDocuments({ kind: "order" })).toBe(2);
  });

  it("pages the guides by topic and order, finds them, filters them and says which can move", async () => {
    await signInAs("support");
    const a = await create({ title: "Receive feed" });
    await create({ title: "Count the store", keywords: ["tally"] });
    const c = await create({ title: "Book a batch", category: "getting-started" });
    await publish(c.id);
    const list = async (q: string) => (await GET(send("GET", `/help${q}`))).json();
    const first = await list("?size=2");
    expect(first).toMatchObject({ total: 3, page: 1, size: 2, counts: { all: 3, published: 1, draft: 2 } });
    expect(first.rows.map((x: { title: string; first: boolean; last: boolean }) => [x.title, x.first, x.last])).toEqual(
      [
        ["Book a batch", true, true],
        ["Receive feed", true, false],
      ],
    );
    const second = await list("?size=2&page=2");
    expect(second.rows.map((x: { title: string; last: boolean }) => [x.title, x.last])).toEqual([
      ["Count the store", true],
    ]);
    expect((await list("?q=TALLY")).rows.map((x: { title: string }) => x.title)).toEqual(["Count the store"]);
    expect((await list("?q=receive-feed")).rows.map((x: { id: string }) => x.id)).toEqual([a.id]);
    // Counts by status follow the search and topic; the status picks the rows.
    expect(await list("?status=published")).toMatchObject({ total: 1, counts: { all: 3, published: 1 } });
    expect(await list("?category=stock&status=draft")).toMatchObject({ total: 2, counts: { all: 2, draft: 2 } });
    expect(await list("?category=nope")).toMatchObject({ total: 3 });
    expect(await list("?q=(")).toMatchObject({ total: 0, rows: [] });
    expect((await GET(send("GET", "/help?size=500"))).status).toBe(400);
  });

  it("opens the first page of 10,000 guides in under a second", async () => {
    await signInAs("support");
    const topics = ["getting-started", "stock", "selling", "payments"];
    await HelpArticleModel.collection.insertMany(
      Array.from({ length: 10_000 }, (_, i) => ({
        slug: `guide-${i}`,
        title: `Guide ${i}`,
        summary: "A short how-to.",
        category: topics[i % topics.length],
        body: "1. Open **Inventory**.",
        keywords: [],
        pages: [],
        roles: [],
        order: i,
        popular: false,
        status: i % 2 ? "published" : "draft",
        helpful: { yes: 0, no: 0 },
        updatedByName: "",
        publishedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
    );
    await HelpArticleModel.syncIndexes();
    const started = performance.now();
    const page = await (await GET(send("GET", "/help"))).json();
    expect(performance.now() - started).toBeLessThan(1000);
    expect(page).toMatchObject({ total: 10_000, size: 50, counts: { published: 5_000, draft: 5_000 } });
    expect(page.rows).toHaveLength(50);
  }, 60_000);

  it("refuses a body that isn't JSON as an empty one", async () => {
    await signInAs("support");
    const a = await create();
    const junk = (path: string) => new Request(url(path), { method: "POST", body: "{not json" });
    expect((await POST(junk("/help"))).status).toBe(400);
    expect((await PATCH(junk(`/help/${a.id}`), ctx({ id: a.id }))).status).toBe(400);
    expect((await STATUS(junk(`/help/${a.id}/status`), ctx({ id: a.id }))).status).toBe(400);
    expect((await ORDER(junk("/help/order"))).status).toBe(400);
  });

  it("keeps when a guide was first published, through drafts and back", async () => {
    await signInAs("support");
    const a = await create();
    const first = (await (await publish(a.id)).json()).article.publishedAt;
    await publish(a.id, "draft");
    expect((await (await publish(a.id)).json()).article.publishedAt).toBe(first);
  });

  it("deletes only drafts", async () => {
    await signInAs("support");
    const a = await create();
    await publish(a.id);
    expect((await DELETE(send("DELETE", `/help/${a.id}`), ctx({ id: a.id }))).status).toBe(409);
    await publish(a.id, "draft");
    expect((await DELETE(send("DELETE", `/help/${a.id}`), ctx({ id: a.id }))).status).toBe(200);
    expect(await HelpArticleModel.countDocuments()).toBe(0);
    expect(await AdminAuditModel.countDocuments({ kind: "delete" })).toBe(1);
  });

  it("uploads a guide's picture and shows it in the console's preview", async () => {
    await signInAs("support");
    const form = new FormData();
    form.set("file", realFile("image/png", 16, "shot.png"));
    const res = await UPLOAD(new Request(url("/help/images"), { method: "POST", body: form }));
    expect(res.status).toBe(201);
    const { url: address } = await res.json();
    expect(address).toMatch(/^\/api\/help\/images\/[0-9a-f-]{36}$/);
    const id = address.split("/").pop();
    const image = await IMAGE(send("GET", `/help/images/${id}`), ctx({ id }));
    expect(image.status).toBe(200);
    expect(image.headers.get("content-type")).toBe("image/png");
    expect((await IMAGE(send("GET", "/help/images/x"), ctx({ id: "x" }))).status).toBe(404);
    const bad = await UPLOAD(new Request(url("/help/images"), { method: "POST", body: "nope" }));
    expect(bad.status).toBe(400);
  });
});
