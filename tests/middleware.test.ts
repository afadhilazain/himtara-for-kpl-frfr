import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

const h = vi.hoisted(() => ({ verifyAccessToken: vi.fn() }));
vi.mock("@/lib/auth/jwt", () => ({ verifyAccessToken: h.verifyAccessToken }));

import { middleware, config } from "@/middleware";

const fetchMock = vi.fn();

const req = (path: string, cookie?: string) =>
  new NextRequest(`http://localhost:3000${path}`, cookie ? { headers: { cookie } } : undefined);

const isNext = (res: Response) => res.headers.get("x-middleware-next") === "1";
const redirectsToLogin = (res: Response) =>
  res.status === 307 && (res.headers.get("location") ?? "").endsWith("/login");

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("middleware: rute publik", () => {
  it.each(["/", "/login", "/login/sub", "/register", "/forgot-password", "/banned"])(
    "%s diteruskan tanpa pengecekan token",
    async (path) => {
      const res = await middleware(req(path));
      expect(isNext(res)).toBe(true);
      expect(h.verifyAccessToken).not.toHaveBeenCalled();
    }
  );

  it("halaman detail gem dan daftar gem bersifat publik", async () => {
    expect(isNext(await middleware(req("/gems/abc123")))).toBe(true);
    expect(isNext(await middleware(req("/gems")))).toBe(true);
  });

  it("path lain yang tidak diproteksi diteruskan", async () => {
    expect(isNext(await middleware(req("/tentang")))).toBe(true);
  });
});

describe("middleware: rute terproteksi", () => {
  it("/gems/submit tanpa token diarahkan ke /login dan cookie dihapus", async () => {
    const res = await middleware(req("/gems/submit"));
    expect(redirectsToLogin(res)).toBe(true);
    expect(res.headers.get("set-cookie")).toContain("x-access-token");
  });

  it("/dashboard dengan access token valid diteruskan", async () => {
    h.verifyAccessToken.mockResolvedValue({ uid: "u1", role: "user" });
    const res = await middleware(req("/dashboard", "x-access-token=good"));
    expect(isNext(res)).toBe(true);
  });

  it("/admin oleh non-admin dijawab 403", async () => {
    h.verifyAccessToken.mockResolvedValue({ uid: "u1", role: "user" });
    const res = await middleware(req("/admin/users", "x-access-token=good"));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "Forbidden: Admin access required" });
  });

  it("/admin oleh admin diteruskan", async () => {
    h.verifyAccessToken.mockResolvedValue({ uid: "u1", role: "admin" });
    const res = await middleware(req("/admin", "x-access-token=good"));
    expect(isNext(res)).toBe(true);
  });

  it("tanpa access token dan tanpa refresh token diarahkan ke /login", async () => {
    const res = await middleware(req("/dashboard"));
    expect(redirectsToLogin(res)).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("access token tidak valid dan tidak ada refresh token diarahkan ke /login", async () => {
    h.verifyAccessToken.mockResolvedValue(null);
    const res = await middleware(req("/dashboard", "x-access-token=bad"));
    expect(redirectsToLogin(res)).toBe(true);
  });
});

describe("middleware: refresh token otomatis", () => {
  const cookie = "x-access-token=old; x-refresh-token=rt";

  it("berhasil: cookie access dan refresh baru disetel", async () => {
    h.verifyAccessToken.mockResolvedValueOnce(null).mockResolvedValueOnce({ uid: "u1", role: "user" });
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ accessToken: "new-a", refreshToken: "new-r" }),
    });
    const res = await middleware(req("/dashboard", cookie));
    expect(isNext(res)).toBe(true);
    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("x-access-token=new-a");
    expect(setCookie).toContain("x-refresh-token=new-r");
    expect(fetchMock.mock.calls[0][0].toString()).toBe("http://localhost:3000/api/auth/refresh");
  });

  it("berhasil tanpa refresh token baru: hanya cookie access (secure di production)", async () => {
    vi.stubEnv("NODE_ENV", "production");
    h.verifyAccessToken.mockResolvedValueOnce(null).mockResolvedValueOnce({ uid: "u1", role: "user" });
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ accessToken: "new-a" }) });
    const res = await middleware(req("/dashboard", cookie));
    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("x-access-token=new-a");
    expect(setCookie).not.toContain("x-refresh-token");
    expect(setCookie).toContain("Secure");
  });

  it("tanpa access token tetapi refresh berhasil", async () => {
    h.verifyAccessToken.mockResolvedValueOnce({ uid: "u1", role: "user" });
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ accessToken: "new-a" }) });
    const res = await middleware(req("/dashboard", "x-refresh-token=rt"));
    expect(isNext(res)).toBe(true);
    expect(h.verifyAccessToken).toHaveBeenCalledTimes(1);
  });

  it("setelah refresh, /admin oleh non-admin tetap 403", async () => {
    h.verifyAccessToken.mockResolvedValueOnce(null).mockResolvedValueOnce({ uid: "u1", role: "user" });
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ accessToken: "new-a" }) });
    const res = await middleware(req("/admin", cookie));
    expect(res.status).toBe(403);
  });

  it("setelah refresh, /admin oleh admin diteruskan", async () => {
    h.verifyAccessToken.mockResolvedValueOnce(null).mockResolvedValueOnce({ uid: "u1", role: "admin" });
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ accessToken: "new-a" }) });
    const res = await middleware(req("/admin", cookie));
    expect(isNext(res)).toBe(true);
  });

  it("endpoint refresh menolak: diarahkan ke /login", async () => {
    h.verifyAccessToken.mockResolvedValue(null);
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({}) });
    const res = await middleware(req("/dashboard", cookie));
    expect(redirectsToLogin(res)).toBe(true);
  });

  it("token baru dari refresh ternyata tidak valid: diarahkan ke /login", async () => {
    h.verifyAccessToken.mockResolvedValue(null);
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ accessToken: "bad" }) });
    const res = await middleware(req("/dashboard", cookie));
    expect(redirectsToLogin(res)).toBe(true);
  });

  it("fetch refresh error: diarahkan ke /login", async () => {
    h.verifyAccessToken.mockResolvedValue(null);
    fetchMock.mockRejectedValue(new Error("network"));
    const res = await middleware(req("/dashboard", cookie));
    expect(redirectsToLogin(res)).toBe(true);
    expect(console.error).toHaveBeenCalled();
  });
});

describe("middleware: konfigurasi", () => {
  it("matcher mengecualikan api, _next, dan favicon", () => {
    expect(config.matcher[0]).toContain("(?!api|_next/static|_next/image|favicon.ico)");
  });
});
