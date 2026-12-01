import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/firebase/client", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn(), getDocs: vi.fn(), query: vi.fn(), where: vi.fn(),
  orderBy: vi.fn(), limit: vi.fn(), Timestamp: class { },
}));
vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn, revalidateTag: vi.fn() }));
vi.mock("@/lib/auth/validate", () => ({
  validateActiveUser: vi.fn(), validateAdmin: vi.fn(), validateOwnerOrAdmin: vi.fn(),
}));

import { getDocs } from "firebase/firestore";
import { searchGemsAction } from "@/actions/gems";
import { generateSearchTokens, generateSearchKeywords } from "@/lib/utils";
import { calculateDistance, formatDistance, encodeGeohash } from "@/lib/geo";

const docs = (items: object[]) => ({
  docs: items.map((d, i) => ({ id: `g${i}`, data: () => d })),
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => { });
});

describe("generateSearchTokens", () => {
  it("kosong jika query < 2 karakter", () => {
    expect(generateSearchTokens("a")).toEqual([]);
    expect(generateSearchTokens("")).toEqual([]);
  });
  it("huruf kecil, buang simbol, dan token 1 huruf", () => {
    expect(generateSearchTokens("Pantai-Indah x")).toEqual(["pantai", "indah"]);
  });
  it("maksimal 30 token", () => {
    const q = Array.from({ length: 40 }, (_, i) => `kata${i}`).join(" ");
    expect(generateSearchTokens(q)).toHaveLength(30);
  });
});

describe("generateSearchKeywords", () => {
  it("membuat kata penuh dan prefix", () => {
    const k = generateSearchKeywords("Pantai");
    expect(k).toEqual(expect.arrayContaining(["pa", "pan", "pantai"]));
  });
  it("mengabaikan teks undefined", () => {
    expect(generateSearchKeywords(undefined, "ab")).toEqual(["ab"]);
  });
  it("maksimal 50 keyword", () => {
    const text = Array.from({ length: 30 }, (_, i) => `kata${i}xyz`).join(" ");
    expect(generateSearchKeywords(text).length).toBeLessThanOrEqual(50);
  });
});

describe("searchGemsAction", () => {
  it("menolak query < 2 karakter", async () => {
    const r = await searchGemsAction("a");
    expect(r.success).toBe(false);
  });

  it("hasil kosong jika tidak ada token valid", async () => {
    const r = await searchGemsAction("a b");
    expect(r.success).toBe(true);
    expect(r.data).toEqual([]);
  });

  it("mengurutkan berdasarkan rating tertinggi", async () => {
    vi.mocked(getDocs).mockResolvedValue(docs([
      { name: "A", ratingAvg: 3, searchKeywords: ["pantai"], createdAt: { seconds: 1, nanoseconds: 0 } },
      { name: "B", ratingAvg: 5, searchKeywords: ["pantai"], createdAt: { seconds: 1, nanoseconds: 0 } },
    ]) as never);
    const r = await searchGemsAction("pantai");
    expect(r.data?.map((g) => g.name)).toEqual(["B", "A"]);
  });

  it("filter AND untuk banyak token", async () => {
    vi.mocked(getDocs).mockResolvedValue(docs([
      { name: "A", ratingAvg: 4, searchKeywords: ["pantai", "indah"], createdAt: { seconds: 1, nanoseconds: 0 } },
      { name: "B", ratingAvg: 5, searchKeywords: ["pantai"], createdAt: { seconds: 1, nanoseconds: 0 } },
    ]) as never);
    const r = await searchGemsAction("pantai indah");
    expect(r.data?.map((g) => g.name)).toEqual(["A"]);
  });

  it("gagal jika Firestore error", async () => {
    vi.mocked(getDocs).mockRejectedValue(new Error("x"));
    const r = await searchGemsAction("pantai");
    expect(r.success).toBe(false);
  });
});

describe("util geo", () => {
  it("jarak titik yang sama = 0", () => {
    expect(calculateDistance({ lat: 1, lng: 1 }, { lat: 1, lng: 1 })).toBe(0);
  });
  it("Jakarta-Bandung sekitar 110-120 km", () => {
    const d = calculateDistance({ lat: -6.2088, lng: 106.8456 }, { lat: -6.9175, lng: 107.6191 });
    expect(d).toBeGreaterThan(100);
    expect(d).toBeLessThan(130);
  });
  it("formatDistance meter dan km", () => {
    expect(formatDistance(0.5)).toBe("500 m");
    expect(formatDistance(5.23)).toBe("5.2 km");
  });
  it("geohash panjang sesuai presisi", () => {
    expect(encodeGeohash(-6.2, 106.8, 7)).toHaveLength(7);
  });
});
