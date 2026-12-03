// actions/gems.ts: pencarian dan destinasi terdekat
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
  Timestamp: class {},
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

import { gemDoc, snap } from "../helpers/fixtures";
import {
  searchGemsAction,
  getGemsByProximityAction,
} from "@/actions/gems";

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  h.collection.mockReturnValue("col");
  h.where.mockImplementation((...a: unknown[]) => ({ t: "where", a }));
  h.orderBy.mockImplementation((...a: unknown[]) => ({ t: "orderBy", a }));
  h.limit.mockImplementation((...a: unknown[]) => ({ t: "limit", a }));
  h.query.mockImplementation((_q: unknown, ...c: unknown[]) => ({ c }));
});

describe("searchGemsAction", () => {
  const withKeywords = (id: string, ratingAvg: number, searchKeywords: string[] | undefined) =>
    gemDoc(id, { ratingAvg, searchKeywords });

  it("menolak query kurang dari 2 karakter", async () => {
    const r = await searchGemsAction("a");
    expect(r.success).toBe(false);
  });

  it("hasil kosong jika tidak ada token yang valid", async () => {
    const r = await searchGemsAction("a b");
    expect(r.success).toBe(true);
    expect(r.data).toEqual([]);
  });

  it("mengurutkan berdasarkan rating tertinggi", async () => {
    h.getDocs.mockResolvedValue(snap([withKeywords("A", 3, ["pantai"]), withKeywords("B", 5, ["pantai"])]));
    const r = await searchGemsAction("pantai");
    expect(r.data?.map((g) => g.name)).toEqual(["B", "A"]);
  });

  it("filter AND untuk banyak token", async () => {
    h.getDocs.mockResolvedValue(
      snap([withKeywords("A", 4, ["pantai", "indah"]), withKeywords("B", 5, ["pantai"])])
    );
    const r = await searchGemsAction("pantai indah");
    expect(r.data?.map((g) => g.name)).toEqual(["A"]);
  });

  it("multi token: gem tanpa searchKeywords tidak ikut", async () => {
    h.getDocs.mockResolvedValue(snap([withKeywords("A", 4, undefined)]));
    const r = await searchGemsAction("pantai indah");
    expect(r.data).toEqual([]);
  });

  it("membatasi limit Firestore = limitCount x 5", async () => {
    h.getDocs.mockResolvedValue(snap([]));
    await searchGemsAction("pantai", 3);
    expect(h.limit).toHaveBeenCalledWith(15);
  });

  it("gagal jika Firestore error", async () => {
    h.getDocs.mockRejectedValue(new Error("x"));
    const r = await searchGemsAction("pantai");
    expect(r.success).toBe(false);
  });
});

describe("getGemsByProximityAction", () => {
  const user = { lat: -6.21, lng: 106.81 };
  const near = gemDoc("near", { coordinates: { lat: -6.2, lng: 106.8 }, ratingAvg: 4, searchKeywords: ["pantai"] });
  const mid = gemDoc("mid", { coordinates: { lat: -6.9, lng: 107.6 }, ratingAvg: 5, searchKeywords: ["bukit"] });
  const far = gemDoc("far", { coordinates: { lat: -4, lng: 138 }, ratingAvg: 2, searchKeywords: undefined });

  beforeEach(() => {
    h.getDocs.mockResolvedValue(snap([far, mid, near]));
  });

  it("default jarak maksimum 1000 km: gem yang terlalu jauh tidak ikut", async () => {
    const r = await getGemsByProximityAction(user);
    expect(r.data?.data.map((g) => g.id)).toEqual(["near", "mid"]);
  });

  it("diurutkan dari yang terdekat dan menyertakan jarak", async () => {
    const r = await getGemsByProximityAction(user, { maxDistanceKm: 5000 });
    expect(r.success).toBe(true);
    expect(r.data?.data.map((g) => g.id)).toEqual(["near", "mid", "far"]);
    expect(r.data?.data[0].distance).toBeLessThan(5);
    expect(h.limit).toHaveBeenCalledWith(500);
  });

  it("filter pulau (dan abaikan 'nusantara')", async () => {
    await getGemsByProximityAction(user, { island: "jawa" });
    expect(h.where).toHaveBeenCalledWith("island", "==", "jawa");
    h.where.mockClear();
    await getGemsByProximityAction(user, { island: "nusantara" });
    expect(h.where).not.toHaveBeenCalledWith("island", "==", expect.anything());
  });

  it("filter jarak maksimum", async () => {
    const r = await getGemsByProximityAction(user, { maxDistanceKm: 200 });
    expect(r.data?.data.map((g) => g.id)).toEqual(["near", "mid"]);
  });

  it("filter kata kunci (gem tanpa keyword tidak ikut)", async () => {
    const r = await getGemsByProximityAction(user, { searchQuery: "pantai" });
    expect(r.data?.data.map((g) => g.id)).toEqual(["near"]);
  });

  it("filter rating minimum", async () => {
    const r = await getGemsByProximityAction(user, { minRating: 4.5 });
    expect(r.data?.data.map((g) => g.id)).toEqual(["mid"]);
  });

  it("paginasi", async () => {
    const r = await getGemsByProximityAction(user, { maxDistanceKm: 5000 }, { page: 2, pageSize: 1 });
    expect(r.data?.data.map((g) => g.id)).toEqual(["mid"]);
    expect(r.data?.pagination).toEqual({ page: 2, pageSize: 1, totalCount: 3, hasMore: true });
  });

  it("gagal jika Firestore error", async () => {
    h.getDocs.mockRejectedValue(new Error("x"));
    const r = await getGemsByProximityAction(user);
    expect(r.success).toBe(false);
    expect(r.message).toBe("Gagal mengambil destinasi terdekat.");
  });
});
