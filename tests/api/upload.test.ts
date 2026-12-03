import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const h = vi.hoisted(() => ({
  jar: {} as Record<string, string>,
  cookiesFn: vi.fn(),
  verifyAccessToken: vi.fn(),
  refreshTokenAction: vi.fn(),
  userGet: vi.fn(),
  save: vi.fn(),
  makePublic: vi.fn(),
  file: vi.fn(),
}));

vi.mock("next/headers", () => ({ cookies: h.cookiesFn }));
vi.mock("@/lib/auth/jwt", () => ({ verifyAccessToken: h.verifyAccessToken }));
vi.mock("@/actions/auth", () => ({ refreshTokenAction: h.refreshTokenAction }));
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: { collection: () => ({ doc: () => ({ get: h.userGet }) }) },
  adminStorage: { bucket: () => ({ name: "bkt", file: h.file }) },
}));

import { POST } from "@/app/api/upload/route";

const png = (name = "foto.png", type = "image/png", size = 10) =>
  new File([new Uint8Array(size)], name, { type });

const post = (files: File[], extra: Record<string, string> = {}) => {
  const fd = new FormData();
  files.forEach((f) => fd.append("files", f));
  fd.append("marker", "1");
  Object.entries(extra).forEach(([k, v]) => fd.append(k, v));
  return new NextRequest("http://localhost:3000/api/upload", { method: "POST", body: fd });
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  for (const k of Object.keys(h.jar)) delete h.jar[k];
  h.jar["x-access-token"] = "tok";
  h.cookiesFn.mockResolvedValue({ get: (n: string) => (h.jar[n] ? { value: h.jar[n] } : undefined) });
  h.verifyAccessToken.mockResolvedValue({ uid: "u1", role: "user" });
  h.userGet.mockResolvedValue({ data: () => ({ status: "active" }) });
  h.save.mockResolvedValue(undefined);
  h.makePublic.mockResolvedValue(undefined);
  h.file.mockImplementation(() => ({ save: h.save, makePublic: h.makePublic }));
});

describe("POST /api/upload: autentikasi", () => {
  it("401 jika tidak ada token dan refresh gagal", async () => {
    delete h.jar["x-access-token"];
    h.refreshTokenAction.mockResolvedValue({ success: false });
    const res = await POST(post([png()]));
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ message: "Unauthorized" });
  });

  it("401 jika refresh berhasil tetapi tanpa data user", async () => {
    delete h.jar["x-access-token"];
    h.refreshTokenAction.mockResolvedValue({ success: true, data: { user: null } });
    expect((await POST(post([png()]))).status).toBe(401);
  });

  it("401 jika refresh berhasil tetapi cookie access tetap kosong", async () => {
    delete h.jar["x-access-token"];
    h.refreshTokenAction.mockResolvedValue({ success: true, data: { user: { uid: "u1" } } });
    expect((await POST(post([png()]))).status).toBe(401);
  });

  it("melanjutkan jika refresh berhasil dan cookie baru tersedia", async () => {
    delete h.jar["x-access-token"];
    h.refreshTokenAction.mockImplementation(async () => {
      h.jar["x-access-token"] = "baru";
      return { success: true, data: { user: { uid: "u1" } } };
    });
    const res = await POST(post([png()]));
    expect(res.status).toBe(200);
  });

  it("401 jika token tidak valid", async () => {
    h.verifyAccessToken.mockResolvedValue(null);
    const res = await POST(post([png()]));
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ message: "Invalid token" });
  });

  it("403 jika data user tidak ada", async () => {
    h.userGet.mockResolvedValue({ data: () => undefined });
    expect((await POST(post([png()]))).status).toBe(403);
  });

  it("403 jika user tidak aktif", async () => {
    h.userGet.mockResolvedValue({ data: () => ({ status: "banned" }) });
    const res = await POST(post([png()]));
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ message: "User is not active" });
  });
});

describe("POST /api/upload: validasi file", () => {
  it("400 jika tidak ada file", async () => {
    const res = await POST(post([]));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ message: "No files provided" });
  });

  it("400 untuk tipe file yang tidak diizinkan", async () => {
    const res = await POST(post([png("dok.pdf", "application/pdf")]));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ message: "Invalid file type: application/pdf" });
    expect(h.save).not.toHaveBeenCalled();
  });

  it("400 untuk file lebih dari 10MB", async () => {
    const res = await POST(post([png("besar.png", "image/png", 10 * 1024 * 1024 + 1)]));
    expect(res.status).toBe(400);
    expect((await res.json()).message).toContain("File too large: besar.png");
  });
});

describe("POST /api/upload: unggah", () => {
  it("berhasil mengunggah beberapa file dan mengembalikan URL publik", async () => {
    const res = await POST(post([png("a.png"), png("b.jpg", "image/jpeg")]));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.message).toBe("2 file(s) uploaded successfully");
    expect(body.data.urls).toHaveLength(2);
    expect(body.data.urls[0]).toMatch(/^https:\/\/storage\.googleapis\.com\/bkt\/gems\/u1\/\d+_0_a\.png$/);
    expect(h.save).toHaveBeenCalledTimes(2);
    expect(h.makePublic).toHaveBeenCalledTimes(2);
  });

  it("memakai folder sesuai field type dan membersihkan nama file", async () => {
    const res = await POST(post([png("foto saya!.png")], { type: "avatars" }));
    const body = await res.json();
    expect(body.data.urls[0]).toMatch(/\/avatars\/u1\/\d+_0_foto_saya_\.png$/);
    expect(h.save).toHaveBeenCalledWith(
      expect.any(Buffer),
      expect.objectContaining({ metadata: expect.objectContaining({ contentType: "image/png" }) })
    );
  });

  it("500 jika penyimpanan gagal", async () => {
    h.save.mockRejectedValue(new Error("storage down"));
    const res = await POST(post([png()]));
    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ message: "Upload failed" });
  });
});
