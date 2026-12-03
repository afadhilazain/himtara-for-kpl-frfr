// actions/gems.ts: ulasan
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

import { ts, snap } from "../helpers/fixtures";
import {
  getGemReviewsAction,
  createReviewAction,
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

describe("getGemReviewsAction", () => {
  const rev = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    data: () => ({ rating: 5, comment: "bagus sekali", gemId: "g1", createdAt: ts(), ...over }),
  });

  beforeEach(() => {
    const users: Record<string, () => Promise<unknown>> = {
      u1: async () => ({ exists: true, data: () => ({ displayName: "Budi" }) }),
      u2: async () => ({ exists: true, data: () => ({}) }),
      u3: async () => {
        throw new Error("gagal");
      },
      u4: async () => ({ exists: false, data: () => undefined }),
    };
    h.adminCollection.mockImplementation(() => ({ doc: (id: string) => ({ get: () => users[id]() }) }));
  });

  it("menambahkan nama pengguna pada setiap ulasan", async () => {
    h.getDocs.mockResolvedValue(
      snap([
        rev("r1", { userId: "u1", updatedAt: ts(9) }),
        rev("r2", { userId: "u2" }),
        rev("r3", { userId: "u3" }),
        rev("r4", { userId: "u4" }),
        rev("r5"),
      ])
    );
    const r = await getGemReviewsAction("g1", 5);
    expect(r.success).toBe(true);
    expect(r.data?.map((x) => x.userName)).toEqual(["Budi", "Pengguna", "Pengguna", "Pengguna", "Pengguna"]);
    expect(r.data?.[0].updatedAt).toEqual({ seconds: 9, nanoseconds: 0 });
    expect(r.data?.[1].updatedAt).toBeUndefined();
    expect(h.limit).toHaveBeenCalledWith(5);
  });

  it("gagal jika Firestore error", async () => {
    h.getDocs.mockRejectedValue(new Error("x"));
    const r = await getGemReviewsAction("g1");
    expect(r.success).toBe(false);
    expect(r.message).toBe("Gagal mengambil ulasan.");
  });
});

describe("getGemReviewsAction: ulasan tanpa timestamp", () => {
  it("createdAt tetap kosong dan nama pengguna default", async () => {
    h.getDocs.mockResolvedValue(snap([{ id: "r1", data: () => ({ rating: 5, comment: "bagus" }) }]));
    h.adminCollection.mockImplementation(() => ({ doc: () => ({ get: vi.fn() }) }));
    const r = await getGemReviewsAction("g1");
    expect(r.success).toBe(true);
    expect(r.data?.[0].createdAt).toBeUndefined();
    expect(r.data?.[0].userName).toBe("Pengguna");
  });
});

describe("createReviewAction", () => {
  const input = { gemId: "g1", userId: "u1", rating: 5, comment: "tempat yang bagus sekali" };

  const setup = (opts: {
    userData?: Record<string, unknown> | null;
    gemExists?: boolean;
    alreadyReviewed?: boolean;
    ratings?: (number | undefined)[];
  } = {}) => {
    const { userData = { status: "active" }, gemExists = true, alreadyReviewed = false, ratings = [5, 3] } = opts;
    const gemRef = {
      get: vi.fn().mockResolvedValue({ exists: gemExists }),
      update: vi.fn().mockResolvedValue(undefined),
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const chain: any = {};
    chain.where = vi.fn(() => chain);
    chain.get = vi
      .fn()
      .mockResolvedValueOnce({ empty: !alreadyReviewed })
      .mockResolvedValueOnce({ docs: ratings.map((rating) => ({ data: () => ({ rating }) })) });
    const reviews = { add: vi.fn().mockResolvedValue({}), where: vi.fn(() => chain) };
    const userGet = vi
      .fn()
      .mockResolvedValue(userData ? { exists: true, data: () => userData } : { exists: false, data: () => undefined });
    h.adminCollection.mockImplementation((name: string) => {
      if (name === "users") return { doc: () => ({ get: userGet }) };
      if (name === "gems") return { doc: () => gemRef };
      return reviews;
    });
    return { gemRef, reviews };
  };

  const login = (token: string | null = "tok") => {
    h.cookiesFn.mockResolvedValue({ get: () => (token ? { value: token } : undefined) });
    h.verifyAccessToken.mockResolvedValue({ uid: "u1" });
  };

  it("gagal jika belum login", async () => {
    login(null);
    const r = await createReviewAction(input);
    expect(r.success).toBe(false);
    expect(r.message).toMatch(/harus login/i);
  });

  it("gagal jika token tidak valid", async () => {
    login();
    h.verifyAccessToken.mockResolvedValue(null);
    const r = await createReviewAction(input);
    expect(r.message).toMatch(/sesi anda telah berakhir/i);
  });

  it("gagal jika userId tidak sesuai token", async () => {
    login();
    const r = await createReviewAction({ ...input, userId: "orang-lain" });
    expect(r.message).toMatch(/tidak memiliki izin/i);
  });

  it("gagal jika akun diblokir", async () => {
    login();
    setup({ userData: { status: "banned" } });
    const r = await createReviewAction(input);
    expect(r.message).toMatch(/diblokir/i);
  });

  it("gagal jika destinasi tidak ada", async () => {
    login();
    setup({ gemExists: false });
    const r = await createReviewAction(input);
    expect(r.message).toMatch(/tidak ditemukan/i);
  });

  it("gagal jika sudah pernah mengulas", async () => {
    login();
    const { reviews } = setup({ alreadyReviewed: true });
    const r = await createReviewAction(input);
    expect(r.message).toMatch(/sudah memberi ulasan/i);
    expect(reviews.add).not.toHaveBeenCalled();
  });

  it("berhasil: menyimpan ulasan dan menghitung ulang rata-rata", async () => {
    login();
    const { gemRef, reviews } = setup({ ratings: [5, 3] });
    const r = await createReviewAction(input);
    expect(r.success).toBe(true);
    expect(reviews.add).toHaveBeenCalledWith(expect.objectContaining({ gemId: "g1", userId: "u1", rating: 5 }));
    expect(gemRef.update).toHaveBeenCalledWith(expect.objectContaining({ ratingAvg: 4, reviewCount: 2 }));
    expect(h.revalidateTag).toHaveBeenCalled();
  });

  it("berhasil walau dokumen user tidak ada", async () => {
    login();
    setup({ userData: null });
    const r = await createReviewAction(input);
    expect(r.success).toBe(true);
  });

  it("rating kosong dihitung 0", async () => {
    login();
    const { gemRef } = setup({ ratings: [undefined] });
    await createReviewAction(input);
    expect(gemRef.update).toHaveBeenCalledWith(expect.objectContaining({ ratingAvg: 0, reviewCount: 1 }));
  });

  it("tanpa ulasan tersisa: rata-rata 0", async () => {
    login();
    const { gemRef } = setup({ ratings: [] });
    await createReviewAction(input);
    expect(gemRef.update).toHaveBeenCalledWith(expect.objectContaining({ ratingAvg: 0, reviewCount: 0 }));
  });

  it("gagal jika terjadi error", async () => {
    login();
    h.adminCollection.mockImplementation(() => {
      throw new Error("x");
    });
    const r = await createReviewAction(input);
    expect(r.success).toBe(false);
    expect(r.message).toBe("Gagal menambahkan ulasan.");
  });
});
