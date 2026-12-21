import { afterEach, describe, expect, it, vi } from "vitest";

const { get, put } = vi.hoisted(() => ({
  put: vi.fn(async (path: string) => ({ url: `https://blob.example/${path}` })),
  get: vi.fn(),
}));
vi.mock("@vercel/blob", () => ({ get, put }));
// The business's farms, whose folders held receipts before businesses.
vi.mock("@/lib/finance/scope", () => ({
  wholeBusiness: (businessId: string) => ({ businessId, farmId: null }),
  farmsOf: async () => ["farm1"],
}));

import {
  localUploads,
  readHelpImage,
  readMessageImage,
  readUpload,
  storeHelpImage,
  storeMessageImage,
  storeUpload,
} from "./uploads";
import { realFile } from "@/test/files";

afterEach(() => vi.unstubAllEnvs());
const file = (type = "image/jpeg", bytes = 10, name = "My receipt (1).jpg") => realFile(type, bytes, name);

describe("receipt uploads", () => {
  it("puts receipts in the private Blob store under the business's folder, served from the app", async () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_x");
    const kept = await storeUpload("biz1", file());
    expect(kept.name).toBe("My receipt 1.jpg");
    expect(kept.url).toMatch(/^\/api\/uploads\/[0-9a-f-]{36}$/);
    const id = kept.url.split("/").pop();
    expect(put).toHaveBeenCalledWith(`receipts/biz1/${id}`, expect.any(File), {
      access: "private",
      contentType: "image/jpeg",
    });
  });

  it("reads them back from the business's folder, then its farms' older ones, and nowhere else", async () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_x");
    const id = "0b7c6f1e-2d3a-4b5c-8d9e-0f1a2b3c4d5e";
    const stream = new ReadableStream();
    get.mockResolvedValueOnce({ statusCode: 200, stream, blob: { contentType: "application/pdf" } });
    expect(await readUpload("biz1", id)).toEqual({ body: stream, type: "application/pdf", name: "" });
    expect(get).toHaveBeenCalledWith(`receipts/biz1/${id}`, { access: "private" });

    // Kept before businesses: in the farm's folder.
    get.mockClear();
    get
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ statusCode: 200, stream, blob: { contentType: "image/png" } });
    expect(await readUpload("biz1", id)).toMatchObject({ type: "image/png" });
    expect(get.mock.calls.map(([path]) => path)).toEqual([`receipts/biz1/${id}`, `receipts/farm1/${id}`]);

    get.mockReset();
    get.mockResolvedValue(null);
    expect(await readUpload("biz2", id)).toBeNull();
    get.mockClear();
    expect(await readUpload("biz1", "../biz2/x")).toBeNull();
    expect(get).not.toHaveBeenCalled();
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
    expect(await readUpload("biz1", id)).toBeNull();
  });

  it("keeps them in memory without a store in development or tests, and refuses in production", async () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
    const kept = await storeUpload("biz1", file("application/pdf", 3, "%%%"));
    expect(kept).toMatchObject({ name: "receipt" });
    const id = kept.url.split("/").pop()!;
    expect(localUploads().get(id)).toMatchObject({ type: "application/pdf", businessId: "biz1" });
    expect(await readUpload("biz1", id)).toMatchObject({ type: "application/pdf", name: "receipt" });
    expect(await readUpload("biz2", id)).toBeNull();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("UPLOADS_LOCAL", "");
    await expect(storeUpload("biz1", file())).rejects.toMatchObject({ status: 503 });
  });

  it("takes photos and PDFs up to 5 MB, and nothing else", async () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
    await expect(storeUpload("f", "text")).rejects.toMatchObject({ status: 400 });
    await expect(storeUpload("f", file("image/jpeg", 0))).rejects.toMatchObject({ status: 400 });
    await expect(storeUpload("f", file("text/html"))).rejects.toMatchObject({ message: /photo/ });
    await expect(storeUpload("f", file("image/png", 5 * 1024 * 1024 + 1))).rejects.toMatchObject({
      message: "Keep it under 5 MB.",
    });
  });
});

describe("help pictures", () => {
  it("go in the private store's help folder, served from the help centre", async () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_x");
    const kept = await storeHelpImage(file("image/webp", 10, "shot.webp"));
    expect(kept.url).toMatch(/^\/api\/help\/images\/[0-9a-f-]{36}$/);
    const id = kept.url.split("/").pop()!;
    expect(put).toHaveBeenCalledWith(`help/${id}`, expect.any(File), { access: "private", contentType: "image/webp" });

    const stream = new ReadableStream();
    get.mockResolvedValueOnce({ statusCode: 200, stream, blob: { contentType: "image/webp" } });
    expect(await readHelpImage(id)).toEqual({ body: stream, type: "image/webp" });
    expect(get).toHaveBeenCalledWith(`help/${id}`, { access: "private" });
    get.mockResolvedValueOnce(null);
    expect(await readHelpImage(id)).toBeNull();
    expect(await readHelpImage("../receipts/x")).toBeNull();
  });

  it("are kept in memory without a store, apart from receipts, and refused in production", async () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
    const kept = await storeHelpImage(file("image/png"));
    const id = kept.url.split("/").pop()!;
    expect(await readHelpImage(id)).toMatchObject({ type: "image/png" });
    // A business can't read it as a receipt, and a receipt isn't a help picture.
    expect(await readUpload("biz1", id)).toBeNull();
    const receipt = (await storeUpload("biz1", file())).url.split("/").pop()!;
    expect(await readHelpImage(receipt)).toBeNull();
    expect(await readHelpImage("0b7c6f1e-2d3a-4b5c-8d9e-0f1a2b3c4d5f")).toBeNull();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("UPLOADS_LOCAL", "");
    await expect(storeHelpImage(file("image/png"))).rejects.toMatchObject({ status: 503 });
  });

  it("take pictures up to 5 MB, and nothing else", async () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
    await expect(storeHelpImage(null)).rejects.toMatchObject({ status: 400 });
    await expect(storeHelpImage(file("application/pdf"))).rejects.toMatchObject({ message: /picture/ });
    await expect(storeHelpImage(file("image/png", 5 * 1024 * 1024 + 1))).rejects.toMatchObject({
      message: "Keep it under 5 MB.",
    });
  });
});

describe("message pictures", () => {
  it("go in the store's messages folder, apart from help pictures, served from the public address", async () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_x");
    const kept = await storeMessageImage(file("image/png", 10, "slide.png"));
    expect(kept.url).toMatch(/^\/api\/public\/messages\/images\/[0-9a-f-]{36}$/);
    const id = kept.url.split("/").pop()!;
    expect(put).toHaveBeenCalledWith(`messages/${id}`, expect.any(File), {
      access: "private",
      contentType: "image/png",
    });
    get.mockResolvedValueOnce({ statusCode: 200, stream: new ReadableStream(), blob: { contentType: "image/png" } });
    expect((await readMessageImage(id))?.type).toBe("image/png");
    expect(get).toHaveBeenCalledWith(`messages/${id}`, { access: "private" });
    vi.unstubAllEnvs();
    // In memory: a help picture is never read as a message's.
    const help = await storeHelpImage(file("image/png", 10, "h.png"));
    expect(await readMessageImage(help.url.split("/").pop()!)).toBeNull();
    const mine = await storeMessageImage(file("image/png", 10, "m.png"));
    expect((await readMessageImage(mine.url.split("/").pop()!))?.type).toBe("image/png");
  });
});
