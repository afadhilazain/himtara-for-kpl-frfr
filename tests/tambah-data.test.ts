import { describe, it, expect, vi, beforeEach } from "vitest";

const set = vi.fn();
vi.mock("@/lib/firebase/client", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn(), getDocs: vi.fn(), query: vi.fn(), where: vi.fn(),
  orderBy: vi.fn(), limit: vi.fn(), Timestamp: class { },
}));
vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn, revalidateTag: vi.fn() }));
vi.mock("@/lib/auth/validate", () => ({
  validateActiveUser: vi.fn(),
  validateAdmin: vi.fn(),
  validateOwnerOrAdmin: vi.fn(),
}));
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: { collection: () => ({ doc: () => ({ id: "gem1", set }) }) },
}));
vi.mock("firebase-admin/firestore", () => ({
  FieldValue: { serverTimestamp: () => "TS" },
}));

import { validateActiveUser } from "@/lib/auth/validate";
import { createGemAction } from "@/actions/gems";
import { createGemSchema } from "@/schemas";

const valid = {
  name: "Pantai Indah",
  description: "Pantai tersembunyi yang indah",
  island: "jawa" as const,
  coordinates: { lat: -6.2, lng: 106.8 },
  images: ["https://img/1.jpg"],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => { });
});

describe("createGemSchema", () => {
  it("menerima data valid", () => {
    expect(createGemSchema.safeParse(valid).success).toBe(true);
  });
  it("menolak nama < 3 karakter", () => {
    expect(createGemSchema.safeParse({ ...valid, name: "ab" }).success).toBe(false);
  });
  it("menolak deskripsi < 10 karakter", () => {
    expect(createGemSchema.safeParse({ ...valid, description: "pendek" }).success).toBe(false);
  });
  it("menolak pulau tidak dikenal", () => {
    expect(createGemSchema.safeParse({ ...valid, island: "mars" }).success).toBe(false);
  });
  it("menolak tanpa gambar", () => {
    expect(createGemSchema.safeParse({ ...valid, images: [] }).success).toBe(false);
  });
});

describe("createGemAction", () => {
  it("gagal jika belum login", async () => {
    vi.mocked(validateActiveUser).mockResolvedValue({ success: false, error: "Belum login" } as never);
    const r = await createGemAction({ ...valid, submittedBy: "u1" });
    expect(r.success).toBe(false);
    expect(set).not.toHaveBeenCalled();
  });

  it("gagal jika submittedBy bukan user yang login", async () => {
    vi.mocked(validateActiveUser).mockResolvedValue({ success: true, user: { uid: "u2" } } as never);
    const r = await createGemAction({ ...valid, submittedBy: "u1" });
    expect(r.success).toBe(false);
    expect(r.message).toMatch(/izin/i);
  });

  it("berhasil: status pending, ada geohash dan keywords", async () => {
    vi.mocked(validateActiveUser).mockResolvedValue({ success: true, user: { uid: "u1" } } as never);
    const r = await createGemAction({ ...valid, submittedBy: "u1" });
    expect(r.success).toBe(true);
    expect(r.data).toEqual({ id: "gem1" });
    const saved = set.mock.calls[0][0];
    expect(saved.status).toBe("pending");
    expect(saved.geohash).toHaveLength(9);
    expect(saved.searchKeywords).toContain("pantai");
  });

  it("gagal jika penyimpanan error", async () => {
    vi.mocked(validateActiveUser).mockResolvedValue({ success: true, user: { uid: "u1" } } as never);
    set.mockRejectedValueOnce(new Error("db"));
    const r = await createGemAction({ ...valid, submittedBy: "u1" });
    expect(r.success).toBe(false);
  });
});
