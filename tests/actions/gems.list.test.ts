// actions/gems.ts: daftar dan detail destinasi
import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  getDocs: vi.fn(),
  collection: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  orderBy: vi.fn(),
  limit: vi.fn(),
  adminCollection: vi.fn(),
  revalidateTag: vi.fn(),
  cookiesFn: vi.fn(),
  verifyAccessToken: vi.fn(),
  validateActiveUser: vi.fn(),
  validateAdmin: vi.fn(),
  validateOwnerOrAdmin: vi.fn(),
}));

vi.mock("firebase/firestore", () => ({
  collection: h.collection,
  getDocs: h.getDocs,
  query: h.query,
  where: h.where,
  orderBy: h.orderBy,
  limit: h.limit,
  Timestamp: class { },
}));
vi.mock("next/cache", () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidateTag: h.revalidateTag,
}));
vi.mock("next/headers", () => ({ cookies: h.cookiesFn }));
vi.mock("@/lib/firebase/client", () => ({ db: {} }));
vi.mock("@/lib/firebase/admin", () => ({ adminDb: { collection: h.adminCollection } }));
vi.mock("firebase-admin/firestore", () => ({ FieldValue: { serverTimestamp: () => "TS" } }));
vi.mock("@/lib/auth/jwt", () => ({ verifyAccessToken: h.verifyAccessToken }));
vi.mock("@/lib/auth/validate", () => ({
  validateActiveUser: h.validateActiveUser,
  validateAdmin: h.validateAdmin,
  validateOwnerOrAdmin: h.validateOwnerOrAdmin,
}));

import { ts, gemDoc, snap, docRef } from "../helpers/fixtures";
import {
  getGemsAction,
  getGemByIdAction,
} from "@/actions/gems";

const useGem = (ref: ReturnType<typeof docRef>) =>
  h.adminCollection.mockImplementation(() => ({ doc: () => ref }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => { });
  h.collection.mockReturnValue("col");
  h.where.mockImplementation((...a: unknown[]) => ({ t: "where", a }));
  h.orderBy.mockImplementation((...a: unknown[]) => ({ t: "orderBy", a }));
  h.limit.mockImplementation((...a: unknown[]) => ({ t: "limit", a }));
  h.query.mockImplementation((_q: unknown, ...c: unknown[]) => ({ c }));
});

describe("getGemsAction", () => {
  it("query publik: hanya approved, urut createdAt desc, limit 10", async () => {
    h.getDocs.mockResolvedValue(snap([gemDoc("a"), gemDoc("b")]));
    const r = await getGemsAction();
    expect(r.success).toBe(true);
    expect(r.data?.data).toHaveLength(2);
    expect(r.data?.pagination).toEqual({ page: 1, pageSize: 9, totalCount: 2, hasMore: false });
    expect(h.where).toHaveBeenCalledWith("status", "==", "approved");
    expect(h.orderBy).toHaveBeenCalledWith("createdAt", "desc");
    expect(h.limit).toHaveBeenCalledWith(10);
  });

  it("hasMore true jika data melebihi pageSize", async () => {
    h.getDocs.mockResolvedValue(snap(Array.from({ length: 10 }, (_, i) => gemDoc(`g${i}`))));
    const r = await getGemsAction();
    expect(r.data?.data).toHaveLength(9);
    expect(r.data?.pagination.hasMore).toBe(true);
  });

  it("paginasi halaman 2", async () => {
    h.getDocs.mockResolvedValue(snap(Array.from({ length: 5 }, (_, i) => gemDoc(`g${i}`))));
    const r = await getGemsAction({}, { page: 2, pageSize: 2 });
    expect(h.limit).toHaveBeenCalledWith(5);
    expect(r.data?.data.map((g) => g.id)).toEqual(["g2", "g3"]);
    expect(r.data?.pagination.hasMore).toBe(true);
  });

  it("filter submittedBy: tidak memaksa status approved", async () => {
    h.getDocs.mockResolvedValue(snap([gemDoc("a", { status: "pending" })]));
    const r = await getGemsAction({ submittedBy: "u1" });
    expect(r.success).toBe(true);
    expect(h.where).toHaveBeenCalledWith("submittedBy", "==", "u1");
    expect(h.where).not.toHaveBeenCalledWith("status", "==", expect.anything());
  });

  it("filter status pending", async () => {
    h.getDocs.mockResolvedValue(snap([]));
    await getGemsAction({ status: "pending" });
    expect(h.where).toHaveBeenCalledWith("status", "==", "pending");
  });

  it("filter pulau dan abaikan 'nusantara'", async () => {
    h.getDocs.mockResolvedValue(snap([]));
    await getGemsAction({ island: "jawa" });
    expect(h.where).toHaveBeenCalledWith("island", "==", "jawa");
    h.where.mockClear();
    await getGemsAction({ island: "nusantara" });
    expect(h.where).not.toHaveBeenCalledWith("island", "==", expect.anything());
  });

  it("filter rating minimum tanpa pencarian memakai query Firestore", async () => {
    h.getDocs.mockResolvedValue(snap([]));
    await getGemsAction({ minRating: 4 });
    expect(h.where).toHaveBeenCalledWith("ratingAvg", ">=", 4);
  });

  it("minRating 0 tidak menambah filter", async () => {
    h.getDocs.mockResolvedValue(snap([]));
    await getGemsAction({ minRating: 0 });
    expect(h.where).not.toHaveBeenCalledWith("ratingAvg", ">=", expect.anything());
  });

  it("pencarian multi token + minRating + urut rating desc (client-side)", async () => {
    h.getDocs.mockResolvedValue(
      snap([
        gemDoc("A", { ratingAvg: 5, searchKeywords: ["pantai", "indah"] }),
        gemDoc("B", { ratingAvg: 4.5, searchKeywords: ["pantai"] }),
        gemDoc("C", { ratingAvg: 3, searchKeywords: ["pantai", "indah"] }),
        gemDoc("D", { ratingAvg: 4, searchKeywords: ["pantai", "indah"] }),
        gemDoc("E", { ratingAvg: 4.8, searchKeywords: undefined }),
      ])
    );
    const r = await getGemsAction({
      searchQuery: "pantai indah",
      minRating: 4,
      sortBy: "ratingAvg",
      sortOrder: "desc",
    });
    expect(r.data?.data.map((g) => g.id)).toEqual(["A", "D"]);
    expect(h.where).toHaveBeenCalledWith("searchKeywords", "array-contains", "pantai");
    expect(h.orderBy).not.toHaveBeenCalled();
    expect(h.limit).toHaveBeenCalledWith(100);
    expect(h.where).not.toHaveBeenCalledWith("ratingAvg", ">=", expect.anything());
  });

  it("pencarian dengan urutan ascending", async () => {
    h.getDocs.mockResolvedValue(
      snap([
        gemDoc("A", { ratingAvg: 5, searchKeywords: ["pantai"] }),
        gemDoc("D", { ratingAvg: 4, searchKeywords: ["pantai"] }),
      ])
    );
    const r = await getGemsAction({ searchQuery: "pantai", sortBy: "ratingAvg", sortOrder: "asc" });
    expect(r.data?.data.map((g) => g.id)).toEqual(["D", "A"]);
  });

  it("pencarian: nilai sortBy yang kosong tidak membuat error", async () => {
    h.getDocs.mockResolvedValue(
      snap([
        gemDoc("A", { reviewCount: undefined, searchKeywords: ["pantai"] }),
        gemDoc("B", { reviewCount: undefined, searchKeywords: ["pantai"] }),
      ])
    );
    const r = await getGemsAction({ searchQuery: "pantai", sortBy: "reviewCount" });
    expect(r.success).toBe(true);
    expect(r.data?.data).toHaveLength(2);
  });

  it("serialisasi timestamp updatedAt dan verifiedAt", async () => {
    h.getDocs.mockResolvedValue(snap([gemDoc("A", { updatedAt: ts(5), verifiedAt: ts(6) })]));
    const r = await getGemsAction();
    expect(r.data?.data[0].updatedAt).toEqual({ seconds: 5, nanoseconds: 0 });
    expect(r.data?.data[0].verifiedAt).toEqual({ seconds: 6, nanoseconds: 0 });
  });

  it("gagal jika Firestore error", async () => {
    h.getDocs.mockRejectedValue(new Error("x"));
    const r = await getGemsAction();
    expect(r.success).toBe(false);
    expect(r.message).toBe("Gagal mengambil data destinasi.");
  });
});

describe("getGemsAction: pengurutan hasil pencarian (kedua arah perbandingan)", () => {
  const unsorted = () =>
    snap([3, 1, 4, 2, 5].map((n) => gemDoc(`g${n}`, { ratingAvg: n, searchKeywords: ["pantai"] })));

  it("descending: rating tertinggi dulu", async () => {
    h.getDocs.mockResolvedValue(unsorted());
    const r = await getGemsAction({ searchQuery: "pantai", sortBy: "ratingAvg", sortOrder: "desc" });
    expect(r.data?.data.map((g) => g.id)).toEqual(["g5", "g4", "g3", "g2", "g1"]);
  });

  it("ascending: rating terendah dulu", async () => {
    h.getDocs.mockResolvedValue(unsorted());
    const r = await getGemsAction({ searchQuery: "pantai", sortBy: "ratingAvg", sortOrder: "asc" });
    expect(r.data?.data.map((g) => g.id)).toEqual(["g1", "g2", "g3", "g4", "g5"]);
  });
});

describe("getGemByIdAction", () => {
  it("tidak ditemukan", async () => {
    useGem(docRef(false));
    const r = await getGemByIdAction("g1");
    expect(r.success).toBe(false);
    expect(r.message).toMatch(/tidak ditemukan/i);
  });

  it("gem approved dapat dilihat siapa saja (timestamp diserialisasi)", async () => {
    useGem(docRef(true, { status: "approved", createdAt: ts(5), updatedAt: ts(6), verifiedAt: ts(7) }));
    const r = await getGemByIdAction("g1");
    expect(r.success).toBe(true);
    expect(r.data?.id).toBe("g1");
    expect(r.data?.updatedAt).toEqual({ seconds: 6, nanoseconds: 0 });
  });

  it("gem tanpa timestamp tetap dikembalikan", async () => {
    useGem(docRef(true, { status: "approved" }));
    const r = await getGemByIdAction("g1");
    expect(r.success).toBe(true);
    expect(r.data?.createdAt).toBeUndefined();
    expect(r.data?.updatedAt).toBeUndefined();
  });

  it("gem pending ditolak untuk tamu", async () => {
    useGem(docRef(true, { status: "pending", submittedBy: "u1" }));
    const r = await getGemByIdAction("g1");
    expect(r.success).toBe(false);
    expect(r.message).toMatch(/tidak memiliki akses/i);
  });

  it("gem pending ditolak untuk user lain", async () => {
    useGem(docRef(true, { status: "pending", submittedBy: "u1" }));
    const r = await getGemByIdAction("g1", "u2", "user");
    expect(r.success).toBe(false);
  });

  it("gem pending dapat dilihat pemilik", async () => {
    useGem(docRef(true, { status: "pending", submittedBy: "u1" }));
    const r = await getGemByIdAction("g1", "u1", "user");
    expect(r.success).toBe(true);
  });

  it("gem pending dapat dilihat admin", async () => {
    useGem(docRef(true, { status: "pending", submittedBy: "u1" }));
    const r = await getGemByIdAction("g1", "u9", "admin");
    expect(r.success).toBe(true);
  });

  it("gagal jika terjadi error", async () => {
    h.adminCollection.mockImplementation(() => {
      throw new Error("x");
    });
    const r = await getGemByIdAction("g1");
    expect(r.success).toBe(false);
    expect(r.message).toBe("Gagal mengambil data destinasi.");
  });
});
