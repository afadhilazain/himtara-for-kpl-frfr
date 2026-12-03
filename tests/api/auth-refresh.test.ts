import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

const h = vi.hoisted(() => ({
  cookiesFn: vi.fn(),
  verifyIdToken: vi.fn(),
  userGet: vi.fn(),
  signAccessToken: vi.fn(),
}));

vi.mock("next/headers", () => ({ cookies: h.cookiesFn }));
vi.mock("@/lib/firebase/admin", () => ({
  adminAuth: { verifyIdToken: h.verifyIdToken },
  adminDb: { collection: () => ({ doc: () => ({ get: h.userGet }) }) },
}));
vi.mock("@/lib/auth/jwt", () => ({ signAccessToken: h.signAccessToken }));

import { POST } from "@/app/api/auth/refresh/route";

const post = (body?: unknown | string) =>
  new NextRequest("http://localhost:3000/api/auth/refresh", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });

const withCookie = (value?: string) =>
  h.cookiesFn.mockResolvedValue({ get: () => (value ? { value } : undefined) });

const goodUser = { uid: "u1", email: "a@b.com", displayName: "A", role: "user", status: "active" };

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  h.signAccessToken.mockResolvedValue("new-access");
  h.verifyIdToken.mockResolvedValue({ uid: "u1", email_verified: true });
  h.userGet.mockResolvedValue({ data: () => goodUser });
});

afterEach(() => vi.unstubAllEnvs());

describe("POST /api/auth/refresh", () => {
  it("400 jika tidak ada refresh token (cookie maupun body)", async () => {
    withCookie(undefined);
    const res = await POST(post({}));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Refresh token required" });
  });

  it("400 jika tidak ada body sama sekali", async () => {
    withCookie(undefined);
    const res = await POST(post("bukan-json"));
    expect(res.status).toBe(400);
  });

  it("memakai refresh token dari cookie", async () => {
    withCookie("cookie-rt");
    const res = await POST(post("bukan-json"));
    expect(res.status).toBe(200);
    expect(h.verifyIdToken).toHaveBeenCalledWith("cookie-rt");
  });

  it("memakai refreshToken dari body jika cookie kosong", async () => {
    withCookie(undefined);
    const res = await POST(post({ refreshToken: "body-rt" }));
    expect(res.status).toBe(200);
    expect(h.verifyIdToken).toHaveBeenCalledWith("body-rt");
  });

  it("cookie diutamakan dibanding body", async () => {
    withCookie("cookie-rt");
    await POST(post({ refreshToken: "body-rt" }));
    expect(h.verifyIdToken).toHaveBeenCalledWith("cookie-rt");
  });

  it("berhasil: mengembalikan access token, data user, dan cookie", async () => {
    withCookie("rt");
    const res = await POST(post({}));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.accessToken).toBe("new-access");
    expect(body.user).toEqual({ uid: "u1", email: "a@b.com", displayName: "A", role: "user", status: "active" });
    expect(res.cookies.get("x-access-token")?.value).toBe("new-access");
    expect(res.cookies.get("x-refresh-token")).toBeUndefined();
  });

  it("email_verified kosong dianggap false dan cookie secure di production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    withCookie("rt");
    h.verifyIdToken.mockResolvedValue({ uid: "u1" });
    const res = await POST(post({}));
    expect(h.signAccessToken).toHaveBeenCalledWith({ uid: "u1", role: "user", email_verified: false });
    expect(res.headers.get("set-cookie")).toContain("Secure");
  });

  it("rotasi: refresh token baru untuk user yang sama disimpan di cookie", async () => {
    withCookie("rt");
    h.verifyIdToken.mockResolvedValue({ uid: "u1", email_verified: true });
    const res = await POST(post({ newRefreshToken: "new-rt" }));
    expect(res.status).toBe(200);
    expect(h.verifyIdToken).toHaveBeenCalledWith("new-rt");
    expect(res.cookies.get("x-refresh-token")?.value).toBe("new-rt");
  });

  it("rotasi: 401 jika refresh token baru milik user lain", async () => {
    withCookie("rt");
    h.verifyIdToken
      .mockResolvedValueOnce({ uid: "u1", email_verified: true })
      .mockResolvedValueOnce({ uid: "u2" });
    const res = await POST(post({ newRefreshToken: "new-rt" }));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Token mismatch" });
  });

  it("404 jika data user tidak ada", async () => {
    withCookie("rt");
    h.userGet.mockResolvedValue({ data: () => undefined });
    const res = await POST(post({}));
    expect(res.status).toBe(404);
  });

  it("403 jika user diblokir", async () => {
    withCookie("rt");
    h.userGet.mockResolvedValue({ data: () => ({ ...goodUser, status: "banned" }) });
    const res = await POST(post({}));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "User banned" });
  });

  it("401 jika verifikasi token gagal", async () => {
    withCookie("rt");
    h.verifyIdToken.mockRejectedValue(new Error("invalid"));
    const res = await POST(post({}));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Invalid refresh token" });
  });
});
