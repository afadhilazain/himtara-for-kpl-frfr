import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const h = vi.hoisted(() => ({
  apps: [] as unknown[],
  initializeApp: vi.fn(),
  cert: vi.fn((c: unknown) => ({ cert: c })),
  settings: vi.fn(),
  bucket: vi.fn(),
  // client SDK
  getApps: vi.fn(),
  initApp: vi.fn(),
  getAuth: vi.fn(),
  getFirestore: vi.fn(),
  getStorage: vi.fn(),
}));

vi.mock("firebase-admin", () => ({
  apps: h.apps,
  initializeApp: h.initializeApp,
  credential: { cert: h.cert },
  firestore: () => ({ settings: h.settings }),
  storage: () => ({ bucket: h.bucket }),
  auth: () => ({ kind: "auth" }),
}));
vi.mock("firebase/app", () => ({ initializeApp: h.initApp, getApps: h.getApps }));
vi.mock("firebase/auth", () => ({ getAuth: h.getAuth }));
vi.mock("firebase/firestore", () => ({ getFirestore: h.getFirestore }));
vi.mock("firebase/storage", () => ({ getStorage: h.getStorage }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.resetModules();
  h.apps.length = 0;
  h.cert.mockImplementation((c: unknown) => ({ cert: c }));
});

afterEach(() => vi.unstubAllEnvs());

describe("firebase admin", () => {
  it("menginisialisasi app jika belum ada, dengan private key yang \\n diubah menjadi baris baru", async () => {
    vi.stubEnv("FIREBASE_ADMIN_PROJECT_ID", "proj");
    vi.stubEnv("FIREBASE_ADMIN_CLIENT_EMAIL", "svc@proj.iam");
    vi.stubEnv("FIREBASE_ADMIN_PRIVATE_KEY", "baris1\\nbaris2");
    vi.stubEnv("NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET", "bkt");
    vi.stubEnv("FIREBASE_ADMIN_DATABASE_NAME", "mydb");
    const mod = await import("@/lib/firebase/admin");
    expect(h.cert).toHaveBeenCalledWith({
      projectId: "proj",
      clientEmail: "svc@proj.iam",
      privateKey: "baris1\nbaris2",
    });
    expect(h.initializeApp).toHaveBeenCalledWith(expect.objectContaining({ storageBucket: "bkt" }));
    expect(h.settings).toHaveBeenCalledWith({
      ignoreUndefinedProperties: true,
      projectId: "proj",
      databaseId: "mydb",
    });
    expect(h.bucket).toHaveBeenCalledWith("bkt");
    expect(mod.adminAuth).toEqual({ kind: "auth" });
    expect(mod.adminDb).toBeDefined();
    expect(mod.adminStorage).toBeDefined();
    expect(mod.default).toBeDefined();
  });

  it("memakai database 'default' dan private key kosong jika env tidak diisi", async () => {
    vi.stubEnv("FIREBASE_ADMIN_PRIVATE_KEY", "");
    vi.stubEnv("FIREBASE_ADMIN_DATABASE_NAME", "");
    delete process.env.FIREBASE_ADMIN_PRIVATE_KEY;
    delete process.env.FIREBASE_ADMIN_DATABASE_NAME;
    await import("@/lib/firebase/admin");
    expect(h.settings).toHaveBeenCalledWith(expect.objectContaining({ databaseId: "default" }));
    expect(h.cert).toHaveBeenCalledWith(expect.objectContaining({ privateKey: undefined }));
  });

  it("tidak menginisialisasi ulang jika app sudah ada", async () => {
    h.apps.push({});
    await import("@/lib/firebase/admin");
    expect(h.initializeApp).not.toHaveBeenCalled();
    expect(h.settings).not.toHaveBeenCalled();
  });
});

describe("firebase client", () => {
  it("membuat app baru jika belum ada", async () => {
    h.getApps.mockReturnValue([]);
    h.initApp.mockReturnValue({ name: "baru" });
    h.getAuth.mockReturnValue("auth");
    h.getFirestore.mockReturnValue("db");
    h.getStorage.mockReturnValue("storage");
    const mod = await import("@/lib/firebase/client");
    expect(h.initApp).toHaveBeenCalledTimes(1);
    expect(mod.app).toEqual({ name: "baru" });
    expect(mod.auth).toBe("auth");
    expect(mod.db).toBe("db");
    expect(mod.storage).toBe("storage");
    expect(h.getFirestore).toHaveBeenCalledWith({ name: "baru" }, "default");
  });

  it("memakai app yang sudah ada", async () => {
    h.getApps.mockReturnValue([{ name: "lama" }]);
    h.getAuth.mockReturnValue("auth");
    h.getFirestore.mockReturnValue("db");
    h.getStorage.mockReturnValue("storage");
    const mod = await import("@/lib/firebase/client");
    expect(h.initApp).not.toHaveBeenCalled();
    expect(mod.app).toEqual({ name: "lama" });
    expect(mod.db).toBe("db");
  });
});
