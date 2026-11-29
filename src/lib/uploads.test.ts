import { afterEach, describe, expect, it, vi } from "vitest";

const { get, put } = vi.hoisted(() => ({
  put: vi.fn(async (path: string) => ({ url: `https://blob.example/${path}` })),
  get: vi.fn(),
}));
vi.mock("@vercel/blob", () => ({ get, put }));

import { localUploads, readUpload, storeUpload } from "./uploads";

afterEach(() => vi.unstubAllEnvs());
const file = (type = "image/jpeg", bytes = 10, name = "My receipt (1).jpg") =>
  new File([new Uint8Array(bytes)], name, { type });

describe("receipt uploads", () => {
  it("puts receipts in the private Blob store under the farm's folder, served from the app", async () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_x");
    const kept = await storeUpload("farm1", file());
    expect(kept.name).toBe("My receipt 1.jpg");
    expect(kept.url).toMatch(/^\/api\/uploads\/[0-9a-f-]{36}$/);
    const id = kept.url.split("/").pop();
    expect(put).toHaveBeenCalledWith(`receipts/farm1/${id}`, expect.any(File), {
      access: "private",
      contentType: "image/jpeg",
    });
  });

  it("reads them back from the farm's own folder only", async () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_x");
    const id = "0b7c6f1e-2d3a-4b5c-8d9e-0f1a2b3c4d5e";
    const stream = new ReadableStream();
    get.mockResolvedValueOnce({ statusCode: 200, stream, blob: { contentType: "application/pdf" } });
    expect(await readUpload("farm1", id)).toEqual({ body: stream, type: "application/pdf", name: "" });
    expect(get).toHaveBeenCalledWith(`receipts/farm1/${id}`, { access: "private" });
    get.mockResolvedValueOnce(null);
    expect(await readUpload("farm2", id)).toBeNull();
    get.mockClear();
    expect(await readUpload("farm1", "../farm2/x")).toBeNull();
    expect(get).not.toHaveBeenCalled();
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
    expect(await readUpload("farm1", id)).toBeNull();
  });

  it("keeps them in memory without a store in development or tests, and refuses in production", async () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
    const kept = await storeUpload("farm1", file("application/pdf", 3, "%%%"));
    expect(kept).toMatchObject({ name: "receipt" });
    const id = kept.url.split("/").pop()!;
    expect(localUploads().get(id)).toMatchObject({ type: "application/pdf", farmId: "farm1" });
    expect(await readUpload("farm1", id)).toMatchObject({ type: "application/pdf", name: "receipt" });
    expect(await readUpload("farm2", id)).toBeNull();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("UPLOADS_LOCAL", "");
    await expect(storeUpload("farm1", file())).rejects.toMatchObject({ status: 503 });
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
