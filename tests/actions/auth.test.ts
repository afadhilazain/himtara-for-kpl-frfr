import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const h = vi.hoisted(() => ({
  jar: {} as Record<string, string>,
  cookieSet: vi.fn(),
  cookieDelete: vi.fn(),
  cookiesFn: vi.fn(),
  verifyIdToken: vi.fn(),
  userDocGet: vi.fn(),
  signAccessToken: vi.fn(),
  verifyAccessToken: vi.fn(),
  createUser: vi.fn(),
  sendVerification: vi.fn(),
  sendReset: vi.fn(),
  signOut: vi.fn(),
  setDoc: vi.fn(),
  signIn: vi.fn(),
  getDoc: vi.fn(),
}));

vi.mock("next/headers", () => ({ cookies: h.cookiesFn }));
vi.mock("@/lib/firebase/client", () => ({ auth: {}, db: {} }));
vi.mock("@/lib/firebase/admin", () => ({
  adminAuth: { verifyIdToken: h.verifyIdToken },
  adminDb: { collection: () => ({ doc: () => ({ get: h.userDocGet }) }) },
}));
vi.mock("@/lib/auth/jwt", () => ({
  signAccessToken: h.signAccessToken,
  verifyAccessToken: h.verifyAccessToken,
}));
vi.mock("firebase/auth", () => ({
  signInWithEmailAndPassword: h.signIn,
  createUserWithEmailAndPassword: h.createUser,
  sendEmailVerification: h.sendVerification,
  sendPasswordResetEmail: h.sendReset,
  signOut: h.signOut,
}));
vi.mock("firebase/firestore", () => ({
  doc: vi.fn(),
  setDoc: h.setDoc,
  updateDoc: vi.fn(),
  getDoc: h.getDoc,
  serverTimestamp: vi.fn(),
}));

import {
  refreshTokenAction,
  getCurrentUserAction,
  registerAction,
  forgotPasswordAction,
  logoutAction,
  loginAction,
} from "@/actions/auth";

const input = { email: "a@b.com", password: "rahasia123" };

function mockUser(emailVerified: boolean) {
  h.signIn.mockResolvedValue({
    user: { uid: "u1", emailVerified, getIdToken: async () => "id-token" },
  } as never);
}
function mockUserDoc(data: object) {
  h.getDoc.mockResolvedValue({ data: () => data } as never);
}

const userDoc = (data: object | undefined) => ({ data: () => data });

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  for (const k of Object.keys(h.jar)) delete h.jar[k];
  h.cookiesFn.mockResolvedValue({
    get: (name: string) => (h.jar[name] ? { value: h.jar[name] } : undefined),
    set: h.cookieSet,
    delete: h.cookieDelete,
  });
  h.signAccessToken.mockResolvedValue("new-access");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("loginAction", () => {
  it("gagal jika email belum diverifikasi", async () => {
    mockUser(false);
    const r = await loginAction(input);
    expect(r.success).toBe(false);
    expect(r.message).toMatch(/verifikasi/i);
  });

  it("gagal jika akun diblokir", async () => {
    mockUser(true);
    mockUserDoc({ status: "banned", role: "user" });
    const r = await loginAction(input);
    expect(r.success).toBe(false);
    expect(r.message).toMatch(/diblokir/i);
  });

  it("berhasil dan menyetel 2 cookie", async () => {
    mockUser(true);
    mockUserDoc({ uid: "u1", email: "a@b.com", displayName: "A", role: "user", status: "active" });
    const r = await loginAction(input);
    expect(r.success).toBe(true);
    expect(h.cookieSet).toHaveBeenCalledTimes(2);
  });

  it("pesan khusus untuk auth/invalid-credential", async () => {
    h.signIn.mockRejectedValue({ code: "auth/invalid-credential" });
    const r = await loginAction(input);
    expect(r.message).toBe("Email atau kata sandi salah.");
  });

  it("pesan umum untuk error lain", async () => {
    h.signIn.mockRejectedValue(new Error("network"));
    const r = await loginAction(input);
    expect(r.message).toMatch(/kesalahan/i);
  });
});

describe("logoutAction: hasil dasar", () => {
  it("berhasil", async () => {
    h.signOut.mockResolvedValue(undefined);
    expect((await logoutAction()).success).toBe(true);
  });
  it("gagal jika signOut error", async () => {
    h.signOut.mockRejectedValue(new Error("x"));
    expect((await logoutAction()).success).toBe(false);
  });
});

describe("refreshTokenAction", () => {
  it("gagal jika tidak ada refresh token", async () => {
    const r = await refreshTokenAction();
    expect(r.success).toBe(false);
    expect(r.message).toBe("No refresh token");
    expect(r.data?.user).toBeNull();
  });

  it("gagal jika data user tidak ditemukan", async () => {
    h.jar["x-refresh-token"] = "rt";
    h.verifyIdToken.mockResolvedValue({ uid: "u1" });
    h.userDocGet.mockResolvedValue(userDoc(undefined));
    const r = await refreshTokenAction();
    expect(r.success).toBe(false);
    expect(r.message).toBe("User not found");
  });

  it("gagal jika user diblokir", async () => {
    h.jar["x-refresh-token"] = "rt";
    h.verifyIdToken.mockResolvedValue({ uid: "u1" });
    h.userDocGet.mockResolvedValue(userDoc({ status: "banned", role: "user" }));
    const r = await refreshTokenAction();
    expect(r.success).toBe(false);
    expect(r.message).toBe("User banned");
  });

  it("berhasil: membuat access token baru dan menyetel cookie", async () => {
    h.jar["x-refresh-token"] = "rt";
    h.verifyIdToken.mockResolvedValue({ uid: "u1", email_verified: true });
    h.userDocGet.mockResolvedValue(
      userDoc({ uid: "u1", email: "a@b.com", displayName: "A", role: "admin", status: "active" })
    );
    const r = await refreshTokenAction();
    expect(r.success).toBe(true);
    expect(r.data?.user).toEqual({ uid: "u1", email: "a@b.com", displayName: "A", role: "admin" });
    expect(h.signAccessToken).toHaveBeenCalledWith({ uid: "u1", role: "admin", email_verified: true });
    expect(h.cookieSet).toHaveBeenCalledWith(
      "x-access-token",
      "new-access",
      expect.objectContaining({ httpOnly: true, maxAge: 15 * 60, secure: false })
    );
  });

  it("email_verified kosong dianggap false, dan cookie secure di production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    h.jar["x-refresh-token"] = "rt";
    h.verifyIdToken.mockResolvedValue({ uid: "u1" });
    h.userDocGet.mockResolvedValue(userDoc({ uid: "u1", role: "user", status: "active" }));
    const r = await refreshTokenAction();
    expect(r.success).toBe(true);
    expect(h.signAccessToken).toHaveBeenCalledWith({ uid: "u1", role: "user", email_verified: false });
    expect(h.cookieSet).toHaveBeenCalledWith(
      "x-access-token",
      "new-access",
      expect.objectContaining({ secure: true })
    );
  });

  it("gagal jika verifikasi token error", async () => {
    h.jar["x-refresh-token"] = "rt";
    h.verifyIdToken.mockRejectedValue(new Error("invalid"));
    const r = await refreshTokenAction();
    expect(r.success).toBe(false);
    expect(r.message).toBe("Failed to refresh token");
  });
});

describe("getCurrentUserAction", () => {
  const goodRefreshSetup = () => {
    h.jar["x-refresh-token"] = "rt";
    h.verifyIdToken.mockResolvedValue({ uid: "u1", email_verified: true });
    h.userDocGet.mockResolvedValue(
      userDoc({ uid: "u1", email: "a@b.com", displayName: "A", role: "user", status: "active" })
    );
  };

  it("tanpa token sama sekali: tidak ada user login", async () => {
    const r = await getCurrentUserAction();
    expect(r.success).toBe(true);
    expect(r.message).toBe("No user logged in");
    expect(r.data?.user).toBeNull();
  });

  it("tanpa access token tapi refresh berhasil", async () => {
    goodRefreshSetup();
    const r = await getCurrentUserAction();
    expect(r.success).toBe(true);
    expect(r.message).toBe("Token refreshed");
    expect(r.data?.user?.uid).toBe("u1");
  });

  it("access token tidak valid dan refresh berhasil", async () => {
    goodRefreshSetup();
    h.jar["x-access-token"] = "expired";
    h.verifyAccessToken.mockResolvedValue(null);
    const r = await getCurrentUserAction();
    expect(r.message).toBe("Token refreshed");
  });

  it("access token tidak valid dan tidak ada refresh token", async () => {
    h.jar["x-access-token"] = "expired";
    h.verifyAccessToken.mockResolvedValue(null);
    const r = await getCurrentUserAction();
    expect(r.success).toBe(true);
    expect(r.message).toBe("Invalid token");
    expect(r.data?.user).toBeNull();
  });

  it("token valid: mengembalikan data user", async () => {
    h.jar["x-access-token"] = "good";
    h.verifyAccessToken.mockResolvedValue({ uid: "u1", role: "admin" });
    h.userDocGet.mockResolvedValue(userDoc({ email: "a@b.com", displayName: "A" }));
    const r = await getCurrentUserAction();
    expect(r.success).toBe(true);
    expect(r.data?.user).toEqual({ uid: "u1", email: "a@b.com", displayName: "A", role: "admin" });
  });

  it("token valid tapi dokumen user kosong: email dan nama string kosong", async () => {
    h.jar["x-access-token"] = "good";
    h.verifyAccessToken.mockResolvedValue({ uid: "u1", role: "user" });
    h.userDocGet.mockResolvedValue(userDoc(undefined));
    const r = await getCurrentUserAction();
    expect(r.data?.user).toEqual({ uid: "u1", email: "", displayName: "", role: "user" });
  });

  it("gagal jika terjadi error", async () => {
    h.cookiesFn.mockRejectedValue(new Error("boom"));
    const r = await getCurrentUserAction();
    expect(r.success).toBe(false);
    expect(r.message).toBe("Failed to get current user");
  });
});

describe("registerAction", () => {
  const input = { displayName: "Budi", email: "b@b.com", password: "rahasia123" };

  it("berhasil: membuat dokumen user dan mengirim email verifikasi", async () => {
    h.createUser.mockResolvedValue({ user: { uid: "u9" } });
    const r = await registerAction(input);
    expect(r.success).toBe(true);
    expect(h.setDoc).toHaveBeenCalledTimes(1);
    const saved = h.setDoc.mock.calls[0][1];
    expect(saved).toMatchObject({ uid: "u9", email: "b@b.com", displayName: "Budi", role: "user", status: "active" });
    expect(h.sendVerification).toHaveBeenCalledTimes(1);
  });

  it("pesan khusus jika email sudah dipakai", async () => {
    h.createUser.mockRejectedValue({ code: "auth/email-already-in-use" });
    const r = await registerAction(input);
    expect(r.success).toBe(false);
    expect(r.message).toBe("Email sudah digunakan.");
  });

  it("pesan umum untuk error lain", async () => {
    h.createUser.mockRejectedValue(new Error("network"));
    const r = await registerAction(input);
    expect(r.success).toBe(false);
    expect(r.message).toMatch(/kesalahan/i);
  });
});

describe("forgotPasswordAction", () => {
  it("berhasil mengirim email reset", async () => {
    h.sendReset.mockResolvedValue(undefined);
    const r = await forgotPasswordAction({ email: "a@b.com" });
    expect(r.success).toBe(true);
    expect(h.sendReset).toHaveBeenCalledTimes(1);
  });

  it("gagal jika Firebase error", async () => {
    h.sendReset.mockRejectedValue(new Error("x"));
    const r = await forgotPasswordAction({ email: "a@b.com" });
    expect(r.success).toBe(false);
  });
});

describe("logoutAction: cookie", () => {
  it("menghapus kedua cookie saat berhasil", async () => {
    h.signOut.mockResolvedValue(undefined);
    const r = await logoutAction();
    expect(r.success).toBe(true);
    expect(h.cookieDelete).toHaveBeenCalledWith("x-access-token");
    expect(h.cookieDelete).toHaveBeenCalledWith("x-refresh-token");
  });
});
