import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { SignJWT } from "jose";

const h = vi.hoisted(() => ({
  cookiesFn: vi.fn(),
  verifyAccessToken: vi.fn(),
  userGet: vi.fn(),
  unstableCache: vi.fn(),
  revalidateTag: vi.fn(),
}));

vi.mock("next/headers", () => ({ cookies: h.cookiesFn }));
vi.mock("@/lib/auth/jwt", () => ({ verifyAccessToken: h.verifyAccessToken }));
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: { collection: () => ({ doc: () => ({ get: h.userGet }) }) },
}));
vi.mock("next/cache", () => ({
  unstable_cache: h.unstableCache,
  revalidateTag: h.revalidateTag,
}));

import {
  validateAuth,
  validateActiveUser,
  validateAdmin,
  validateUserOwnership,
  validateOwnerOrAdmin,
} from "@/lib/auth/validate";
import {
  CACHE_TAGS,
  CACHE_DURATION,
  revalidateGemsCache,
  revalidateGemCache,
  revalidateReviewsCache,
  createCachedFunction,
} from "@/lib/cache";
import { ISLANDS, ISLAND_OPTIONS } from "@/types/firestore";

const dbUser = (data: Record<string, unknown> | null) =>
  h.userGet.mockResolvedValue(data ? { exists: true, data: () => data } : { exists: false, data: () => undefined });

const login = (role: "user" | "admin" = "user", uid = "u1") => {
  h.cookiesFn.mockResolvedValue({ get: () => ({ value: "tok" }) });
  h.verifyAccessToken.mockResolvedValue({ uid, role, email_verified: true });
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("validateAuth", () => {
  it("gagal tanpa token", async () => {
    h.cookiesFn.mockResolvedValue({ get: () => undefined });
    const r = await validateAuth();
    expect(r.success).toBe(false);
    expect(r.error).toMatch(/harus login/i);
  });

  it("gagal jika token tidak valid", async () => {
    h.cookiesFn.mockResolvedValue({ get: () => ({ value: "x" }) });
    h.verifyAccessToken.mockResolvedValue(null);
    expect((await validateAuth()).error).toMatch(/sesi anda telah berakhir/i);
  });

  it("berhasil: mengembalikan data user dari token", async () => {
    login("admin", "u7");
    const r = await validateAuth();
    expect(r).toEqual({
      success: true,
      user: { uid: "u7", email: "", role: "admin", email_verified: true },
    });
  });

  it("gagal jika terjadi error", async () => {
    h.cookiesFn.mockRejectedValue(new Error("x"));
    expect((await validateAuth()).error).toBe("Gagal memvalidasi autentikasi.");
  });
});

describe("validateActiveUser", () => {
  it("meneruskan kegagalan autentikasi", async () => {
    h.cookiesFn.mockResolvedValue({ get: () => undefined });
    expect((await validateActiveUser()).success).toBe(false);
  });

  it("gagal jika akun tidak ada", async () => {
    login();
    dbUser(null);
    expect((await validateActiveUser()).error).toBe("Akun tidak ditemukan.");
  });

  it("gagal jika akun diblokir", async () => {
    login();
    dbUser({ status: "banned" });
    expect((await validateActiveUser()).error).toBe("Akun Anda telah diblokir.");
  });

  it("berhasil untuk akun aktif", async () => {
    login();
    dbUser({ status: "active" });
    const r = await validateActiveUser();
    expect(r.success).toBe(true);
    expect(r.user?.uid).toBe("u1");
  });

  it("gagal jika database error", async () => {
    login();
    h.userGet.mockRejectedValue(new Error("x"));
    expect((await validateActiveUser()).error).toBe("Gagal memvalidasi status akun.");
  });
});

describe("validateAdmin", () => {
  it("meneruskan kegagalan autentikasi", async () => {
    h.cookiesFn.mockResolvedValue({ get: () => undefined });
    expect((await validateAdmin()).success).toBe(false);
  });

  it("gagal jika role di token bukan admin", async () => {
    login("user");
    expect((await validateAdmin()).error).toMatch(/tidak memiliki izin/i);
  });

  it("gagal jika akun tidak ada", async () => {
    login("admin");
    dbUser(null);
    expect((await validateAdmin()).error).toBe("Akun tidak ditemukan.");
  });

  it("gagal jika admin diblokir", async () => {
    login("admin");
    dbUser({ status: "banned", role: "admin" });
    expect((await validateAdmin()).error).toBe("Akun Anda telah diblokir.");
  });

  it("gagal jika role di database sudah dicabut", async () => {
    login("admin");
    dbUser({ status: "active", role: "user" });
    expect((await validateAdmin()).error).toBe("Anda tidak memiliki izin admin.");
  });

  it("berhasil untuk admin yang valid", async () => {
    login("admin");
    dbUser({ status: "active", role: "admin" });
    const r = await validateAdmin();
    expect(r.success).toBe(true);
    expect(r.user?.role).toBe("admin");
  });

  it("gagal jika database error", async () => {
    login("admin");
    h.userGet.mockRejectedValue(new Error("x"));
    expect((await validateAdmin()).error).toBe("Gagal memvalidasi status admin.");
  });
});

describe("validateUserOwnership", () => {
  it("meneruskan kegagalan validasi user aktif", async () => {
    h.cookiesFn.mockResolvedValue({ get: () => undefined });
    expect((await validateUserOwnership("u1")).success).toBe(false);
  });

  it("gagal jika userId tidak sama", async () => {
    login("user", "u1");
    dbUser({ status: "active" });
    const r = await validateUserOwnership("u2");
    expect(r.success).toBe(false);
    expect(r.error).toMatch(/tidak memiliki izin/i);
  });

  it("berhasil jika userId sama", async () => {
    login("user", "u1");
    dbUser({ status: "active" });
    expect((await validateUserOwnership("u1")).success).toBe(true);
  });
});

describe("validateOwnerOrAdmin", () => {
  it("meneruskan kegagalan dengan isAdmin false", async () => {
    h.cookiesFn.mockResolvedValue({ get: () => undefined });
    const r = await validateOwnerOrAdmin("u1");
    expect(r.success).toBe(false);
    expect(r.isAdmin).toBe(false);
  });

  it("gagal jika bukan pemilik dan bukan admin", async () => {
    login("user", "u2");
    dbUser({ status: "active", role: "user" });
    const r = await validateOwnerOrAdmin("u1");
    expect(r.success).toBe(false);
    expect(r.isAdmin).toBe(false);
  });

  it("pemilik non-admin diizinkan", async () => {
    login("user", "u1");
    dbUser({ status: "active", role: "user" });
    const r = await validateOwnerOrAdmin("u1");
    expect(r.success).toBe(true);
    expect(r.isAdmin).toBe(false);
  });

  it("admin (bukan pemilik) diizinkan setelah dicek ke database", async () => {
    login("admin", "adm");
    dbUser({ status: "active", role: "admin" });
    const r = await validateOwnerOrAdmin("u1");
    expect(r.success).toBe(true);
    expect(r.isAdmin).toBe(true);
  });

  it("admin yang role-nya sudah dicabut di database ditolak", async () => {
    login("admin", "adm");
    dbUser({ status: "active", role: "user" });
    const r = await validateOwnerOrAdmin("u1");
    expect(r.success).toBe(false);
    expect(r.isAdmin).toBe(false);
  });

  it("admin yang juga pemilik tidak perlu cek admin ulang", async () => {
    login("admin", "u1");
    dbUser({ status: "active", role: "admin" });
    const r = await validateOwnerOrAdmin("u1");
    expect(r.success).toBe(true);
    expect(r.isAdmin).toBe(true);
    expect(h.userGet).toHaveBeenCalledTimes(1);
  });
});

describe("cache", () => {
  it("tag dinamis", () => {
    expect(CACHE_TAGS.GEM_DETAIL("a1")).toBe("gem-a1");
    expect(CACHE_TAGS.GEM_REVIEWS("a1")).toBe("reviews-a1");
    expect(CACHE_DURATION.MEDIUM).toBe(300);
  });

  it("revalidateGemsCache: 4 tag", () => {
    revalidateGemsCache();
    expect(h.revalidateTag).toHaveBeenCalledTimes(4);
    expect(h.revalidateTag).toHaveBeenCalledWith("gems-list", "max");
  });

  it("revalidateGemCache: tag detail + 4 tag daftar", () => {
    revalidateGemCache("a1");
    expect(h.revalidateTag).toHaveBeenCalledTimes(5);
    expect(h.revalidateTag).toHaveBeenCalledWith("gem-a1", "max");
  });

  it("revalidateReviewsCache: 3 tag", () => {
    revalidateReviewsCache("a1");
    expect(h.revalidateTag).toHaveBeenCalledTimes(3);
    expect(h.revalidateTag).toHaveBeenCalledWith("reviews-a1", "max");
  });

  it("createCachedFunction: revalidate default 300 detik", () => {
    const fn = async () => 1;
    createCachedFunction(fn, ["k"], { tags: ["t"] });
    expect(h.unstableCache).toHaveBeenCalledWith(fn, ["k"], { tags: ["t"], revalidate: 300 });
  });

  it("createCachedFunction: revalidate khusus", () => {
    const fn = async () => 1;
    createCachedFunction(fn, ["k"], { tags: ["t"], revalidate: 10 });
    expect(h.unstableCache).toHaveBeenCalledWith(fn, ["k"], { tags: ["t"], revalidate: 10 });
  });
});

describe("types/firestore: konstanta pulau", () => {
  it("ISLAND_OPTIONS tidak memuat 'nusantara'", () => {
    expect(ISLANDS.some((i) => i.value === "nusantara")).toBe(true);
    expect(ISLAND_OPTIONS.some((i) => i.value === "nusantara")).toBe(false);
    expect(ISLAND_OPTIONS).toHaveLength(ISLANDS.length - 1);
  });
});

describe("jwt", () => {
  const payload = { uid: "u1", role: "user" as const, email_verified: true };

  beforeEach(() => {
    vi.doUnmock("@/lib/auth/jwt");
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("sign lalu verify menghasilkan payload yang sama (secret dari env)", async () => {
    vi.stubEnv("JWT_SECRET", "rahasia-test");
    const jwt = await vi.importActual<typeof import("@/lib/auth/jwt")>("@/lib/auth/jwt");
    const token = await jwt.signAccessToken(payload);
    expect(token.split(".")).toHaveLength(3);
    const decoded = await jwt.verifyAccessToken(token);
    expect(decoded).toMatchObject(payload);
  });

  it("memakai secret default jika JWT_SECRET kosong", async () => {
    vi.stubEnv("JWT_SECRET", "");
    const jwt = await vi.importActual<typeof import("@/lib/auth/jwt")>("@/lib/auth/jwt");
    const token = await jwt.signAccessToken(payload);
    expect(await jwt.verifyAccessToken(token)).toMatchObject({ uid: "u1" });
  });

  it("verify mengembalikan null untuk token sampah", async () => {
    const jwt = await vi.importActual<typeof import("@/lib/auth/jwt")>("@/lib/auth/jwt");
    expect(await jwt.verifyAccessToken("bukan-token")).toBeNull();
  });

  it("verify mengembalikan null untuk token dengan secret berbeda", async () => {
    vi.stubEnv("JWT_SECRET", "rahasia-test");
    const jwt = await vi.importActual<typeof import("@/lib/auth/jwt")>("@/lib/auth/jwt");
    const forged = await new SignJWT({ uid: "u1" })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("15m")
      .sign(new TextEncoder().encode("secret-lain"));
    expect(await jwt.verifyAccessToken(forged)).toBeNull();
  });

  it("verify mengembalikan null untuk token kedaluwarsa", async () => {
    vi.stubEnv("JWT_SECRET", "rahasia-test");
    const jwt = await vi.importActual<typeof import("@/lib/auth/jwt")>("@/lib/auth/jwt");
    const expired = await new SignJWT({ uid: "u1" })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime(1)
      .sign(new TextEncoder().encode("rahasia-test"));
    expect(await jwt.verifyAccessToken(expired)).toBeNull();
  });
});
