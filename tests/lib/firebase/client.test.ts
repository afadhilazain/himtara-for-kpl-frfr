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
