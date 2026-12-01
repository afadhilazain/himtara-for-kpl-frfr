import { describe, it, expect, vi, beforeEach } from "vitest";

const cookieSet = vi.fn();
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ set: cookieSet, get: vi.fn(), delete: vi.fn() })),
}));
vi.mock("@/lib/firebase/client", () => ({ auth: {}, db: {} }));
vi.mock("@/lib/firebase/admin", () => ({ adminAuth: {}, adminDb: {} }));
vi.mock("@/lib/auth/jwt", () => ({
  signAccessToken: vi.fn(async () => "access-token"),
  verifyAccessToken: vi.fn(),
}));
vi.mock("firebase/auth", () => ({
  signInWithEmailAndPassword: vi.fn(),
  createUserWithEmailAndPassword: vi.fn(),
  sendEmailVerification: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("firebase/firestore", () => ({
  doc: vi.fn(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  getDoc: vi.fn(),
  serverTimestamp: vi.fn(),
}));

import { signInWithEmailAndPassword, signOut } from "firebase/auth";
import { getDoc } from "firebase/firestore";
import { loginAction, logoutAction } from "@/actions/auth";
import { loginSchema } from "@/schemas";

const input = { email: "a@b.com", password: "rahasia123" };

function mockUser(emailVerified: boolean) {
  vi.mocked(signInWithEmailAndPassword).mockResolvedValue({
    user: { uid: "u1", emailVerified, getIdToken: async () => "id-token" },
  } as never);
}
function mockUserDoc(data: object) {
  vi.mocked(getDoc).mockResolvedValue({ data: () => data } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => { });
});

describe("loginSchema", () => {
  it("menerima input valid", () => {
    expect(loginSchema.safeParse(input).success).toBe(true);
  });
  it("menolak email tidak valid", () => {
    expect(loginSchema.safeParse({ ...input, email: "salah" }).success).toBe(false);
  });
  it("menolak password < 6 karakter", () => {
    expect(loginSchema.safeParse({ ...input, password: "123" }).success).toBe(false);
  });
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
    expect(cookieSet).toHaveBeenCalledTimes(2);
  });

  it("pesan khusus untuk auth/invalid-credential", async () => {
    vi.mocked(signInWithEmailAndPassword).mockRejectedValue({ code: "auth/invalid-credential" });
    const r = await loginAction(input);
    expect(r.message).toBe("Email atau kata sandi salah.");
  });

  it("pesan umum untuk error lain", async () => {
    vi.mocked(signInWithEmailAndPassword).mockRejectedValue(new Error("network"));
    const r = await loginAction(input);
    expect(r.message).toMatch(/kesalahan/i);
  });
});

describe("logoutAction", () => {
  it("berhasil", async () => {
    vi.mocked(signOut).mockResolvedValue(undefined);
    expect((await logoutAction()).success).toBe(true);
  });
  it("gagal jika signOut error", async () => {
    vi.mocked(signOut).mockRejectedValue(new Error("x"));
    expect((await logoutAction()).success).toBe(false);
  });
});
