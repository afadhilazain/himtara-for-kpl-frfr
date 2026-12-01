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

import {
  getGemsAction,
  getGemByIdAction,
  searchGemsAction,
  getGemsByProximityAction,
  updateGemAction,
  deleteGemAction,
  getGemReviewsAction,
  createReviewAction,
  adminApproveGemAction,
  adminRejectGemAction,
  adminUpdateGemStatusAction,
  getGemStatsAction,
  revalidateAllCacheAction,
  revalidateSpecificCacheAction,
} from "@/actions/gems";

// ---------- helpers ----------
const ts = (s = 1) => ({ seconds: s, nanoseconds: 0 });
const gemDoc = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  data: () => ({
    name: id,
    status: "approved",
    ratingAvg: 3,
    reviewCount: 1,
    searchKeywords: [],
    coordinates: { lat: 0, lng: 0 },
    createdAt: ts(),
    ...over,
  }),
});
const snap = (docs: unknown[]) => ({ docs });

const docRef = (exists: boolean, data: Record<string, unknown> = {}, id = "g1") => ({
  get: vi.fn().mockResolvedValue({ exists, id, data: () => data }),
  update: vi.fn().mockResolvedValue(undefined),
  delete: vi.fn().mockResolvedValue(undefined),
});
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

// ---------- getGemsAction ----------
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

// ---------- getGemByIdAction ----------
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

// ---------- searchGemsAction (tambahan) ----------
describe("searchGemsAction (tambahan)", () => {
  it("membatasi limit Firestore = limitCount x 5", async () => {
    h.getDocs.mockResolvedValue(snap([]));
    await searchGemsAction("pantai", 3);
    expect(h.limit).toHaveBeenCalledWith(15);
  });

  it("multi token: gem tanpa searchKeywords tidak ikut", async () => {
    h.getDocs.mockResolvedValue(snap([gemDoc("A", { searchKeywords: undefined })]));
    const r = await searchGemsAction("pantai indah");
    expect(r.data).toEqual([]);
  });
});

// ---------- getGemsByProximityAction ----------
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

// ---------- updateGemAction ----------
describe("updateGemAction", () => {
  const pending = { status: "pending", submittedBy: "u1", name: "Lama", description: "Deskripsi lama panjang" };
  const asOwner = () => h.validateOwnerOrAdmin.mockResolvedValue({ success: true, user: { uid: "u1" }, isAdmin: false });

  it("tidak ditemukan", async () => {
    useGem(docRef(false));
    const r = await updateGemAction("g1", { name: "Baru" });
    expect(r.success).toBe(false);
  });

  it("ditolak jika validasi gagal (pesan dari validator)", async () => {
    useGem(docRef(true, pending));
    h.validateOwnerOrAdmin.mockResolvedValue({ success: false, error: "Bukan pemilik" });
    const r = await updateGemAction("g1", { name: "Baru" });
    expect(r.message).toBe("Bukan pemilik");
  });

  it("ditolak jika validasi gagal tanpa pesan (pesan default)", async () => {
    useGem(docRef(true, pending));
    h.validateOwnerOrAdmin.mockResolvedValue({ success: false });
    const r = await updateGemAction("g1", { name: "Baru" });
    expect(r.message).toMatch(/tidak memiliki izin/i);
  });

  it("non-admin tidak boleh mengubah gem yang sudah approved", async () => {
    useGem(docRef(true, { ...pending, status: "approved" }));
    asOwner();
    const r = await updateGemAction("g1", { name: "Baru" });
    expect(r.success).toBe(false);
    expect(r.message).toMatch(/masih menunggu/i);
  });

  it("pemilik mengubah nama: keyword dibuat ulang dengan deskripsi lama", async () => {
    const ref = docRef(true, pending);
    useGem(ref);
    asOwner();
    const r = await updateGemAction("g1", { name: "Baru" });
    expect(r.success).toBe(true);
    const arg = ref.update.mock.calls[0][0];
    expect(arg.searchKeywords).toEqual(expect.arrayContaining(["baru", "deskripsi"]));
    expect(arg.geohash).toBeUndefined();
    expect(h.revalidateTag).toHaveBeenCalled();
  });

  it("mengubah deskripsi: keyword memakai nama lama", async () => {
    const ref = docRef(true, pending);
    useGem(ref);
    asOwner();
    await updateGemAction("g1", { description: "Deskripsi terbaru sekali" });
    const arg = ref.update.mock.calls[0][0];
    expect(arg.searchKeywords).toEqual(expect.arrayContaining(["lama", "terbaru"]));
  });

  it("mengubah koordinat: geohash dibuat ulang", async () => {
    const ref = docRef(true, pending);
    useGem(ref);
    asOwner();
    await updateGemAction("g1", { coordinates: { lat: -6.2, lng: 106.8 } });
    const arg = ref.update.mock.calls[0][0];
    expect(arg.geohash).toHaveLength(9);
    expect(arg.searchKeywords).toBeUndefined();
  });

  it("admin boleh mengubah gem approved", async () => {
    const ref = docRef(true, { ...pending, status: "approved" });
    useGem(ref);
    h.validateOwnerOrAdmin.mockResolvedValue({ success: true, user: { uid: "adm" }, isAdmin: true });
    const r = await updateGemAction("g1", {});
    expect(r.success).toBe(true);
    expect(ref.update).toHaveBeenCalledTimes(1);
  });

  it("gagal jika update error", async () => {
    const ref = docRef(true, pending);
    ref.update.mockRejectedValue(new Error("x"));
    useGem(ref);
    asOwner();
    const r = await updateGemAction("g1", { name: "Baru" });
    expect(r.success).toBe(false);
    expect(r.message).toBe("Gagal memperbarui destinasi.");
  });
});

// ---------- deleteGemAction ----------
describe("deleteGemAction", () => {
  const pending = { status: "pending", submittedBy: "u1" };

  it("tidak ditemukan", async () => {
    useGem(docRef(false));
    const r = await deleteGemAction("g1");
    expect(r.success).toBe(false);
  });

  it("ditolak jika validasi gagal (dengan dan tanpa pesan)", async () => {
    useGem(docRef(true, pending));
    h.validateOwnerOrAdmin.mockResolvedValue({ success: false, error: "Bukan pemilik" });
    expect((await deleteGemAction("g1")).message).toBe("Bukan pemilik");
    h.validateOwnerOrAdmin.mockResolvedValue({ success: false });
    expect((await deleteGemAction("g1")).message).toMatch(/tidak memiliki izin/i);
  });

  it("non-admin tidak boleh menghapus gem approved", async () => {
    useGem(docRef(true, { ...pending, status: "approved" }));
    h.validateOwnerOrAdmin.mockResolvedValue({ success: true, user: { uid: "u1" }, isAdmin: false });
    const r = await deleteGemAction("g1");
    expect(r.success).toBe(false);
    expect(r.message).toMatch(/masih menunggu/i);
  });

  it("pemilik menghapus gem pending", async () => {
    const ref = docRef(true, pending);
    useGem(ref);
    h.validateOwnerOrAdmin.mockResolvedValue({ success: true, user: { uid: "u1" }, isAdmin: false });
    const r = await deleteGemAction("g1");
    expect(r.success).toBe(true);
    expect(ref.delete).toHaveBeenCalledTimes(1);
  });

  it("gagal jika delete error", async () => {
    const ref = docRef(true, pending);
    ref.delete.mockRejectedValue(new Error("x"));
    useGem(ref);
    h.validateOwnerOrAdmin.mockResolvedValue({ success: true, user: { uid: "u1" }, isAdmin: true });
    const r = await deleteGemAction("g1");
    expect(r.success).toBe(false);
    expect(r.message).toBe("Gagal menghapus destinasi.");
  });
});

// ---------- getGemReviewsAction ----------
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

// ---------- createReviewAction ----------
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

// ---------- aksi admin ----------
describe("adminApproveGemAction", () => {
  it("ditolak jika bukan admin", async () => {
    h.validateAdmin.mockResolvedValue({ success: false, error: "Bukan admin" });
    const r = await adminApproveGemAction("g1", "adm");
    expect(r).toEqual({ success: false, message: "Bukan admin" });
  });

  it("tidak ditemukan", async () => {
    h.validateAdmin.mockResolvedValue({ success: true });
    useGem(docRef(false));
    const r = await adminApproveGemAction("g1", "adm");
    expect(r.success).toBe(false);
  });

  it("berhasil menyetujui", async () => {
    h.validateAdmin.mockResolvedValue({ success: true });
    const ref = docRef(true);
    useGem(ref);
    const r = await adminApproveGemAction("g1", "adm");
    expect(r.success).toBe(true);
    expect(ref.update).toHaveBeenCalledWith(expect.objectContaining({ status: "approved", verifiedBy: "adm" }));
  });

  it("gagal jika error", async () => {
    h.validateAdmin.mockResolvedValue({ success: true });
    const ref = docRef(true);
    ref.update.mockRejectedValue(new Error("x"));
    useGem(ref);
    const r = await adminApproveGemAction("g1", "adm");
    expect(r.message).toBe("Gagal menyetujui destinasi.");
  });
});

describe("adminRejectGemAction", () => {
  it("ditolak jika bukan admin", async () => {
    h.validateAdmin.mockResolvedValue({ success: false, error: "Bukan admin" });
    expect((await adminRejectGemAction("g1")).message).toBe("Bukan admin");
  });

  it("tidak ditemukan", async () => {
    h.validateAdmin.mockResolvedValue({ success: true });
    useGem(docRef(false));
    expect((await adminRejectGemAction("g1")).success).toBe(false);
  });

  it("memakai alasan default jika tidak diberikan", async () => {
    h.validateAdmin.mockResolvedValue({ success: true });
    const ref = docRef(true);
    useGem(ref);
    const r = await adminRejectGemAction("g1");
    expect(r.success).toBe(true);
    expect(ref.update).toHaveBeenCalledWith(
      expect.objectContaining({ status: "rejected", rejectionReason: "Tidak memenuhi kriteria" })
    );
  });

  it("memakai alasan yang diberikan", async () => {
    h.validateAdmin.mockResolvedValue({ success: true });
    const ref = docRef(true);
    useGem(ref);
    await adminRejectGemAction("g1", "Foto buram");
    expect(ref.update).toHaveBeenCalledWith(expect.objectContaining({ rejectionReason: "Foto buram" }));
  });

  it("gagal jika error", async () => {
    h.validateAdmin.mockResolvedValue({ success: true });
    const ref = docRef(true);
    ref.update.mockRejectedValue(new Error("x"));
    useGem(ref);
    expect((await adminRejectGemAction("g1")).message).toBe("Gagal menolak destinasi.");
  });
});

describe("adminUpdateGemStatusAction", () => {
  it("ditolak jika bukan admin", async () => {
    h.validateAdmin.mockResolvedValue({ success: false, error: "Bukan admin" });
    expect((await adminUpdateGemStatusAction("g1", "approved")).message).toBe("Bukan admin");
  });

  it("tidak ditemukan", async () => {
    h.validateAdmin.mockResolvedValue({ success: true });
    useGem(docRef(false));
    expect((await adminUpdateGemStatusAction("g1", "approved")).success).toBe(false);
  });

  it("approved: mengisi verifiedBy dan menghapus alasan penolakan", async () => {
    h.validateAdmin.mockResolvedValue({ success: true });
    const ref = docRef(true);
    useGem(ref);
    const r = await adminUpdateGemStatusAction("g1", "approved", "adm");
    expect(r.message).toBe("Destinasi berhasil disetujui.");
    expect(ref.update).toHaveBeenCalledWith(
      expect.objectContaining({ status: "approved", verifiedBy: "adm", rejectionReason: null })
    );
  });

  it("rejected: alasan default dan alasan khusus", async () => {
    h.validateAdmin.mockResolvedValue({ success: true });
    const ref = docRef(true);
    useGem(ref);
    const r1 = await adminUpdateGemStatusAction("g1", "rejected");
    expect(r1.message).toBe("Destinasi berhasil ditolak.");
    expect(ref.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ rejectionReason: "Tidak memenuhi kriteria" })
    );
    await adminUpdateGemStatusAction("g1", "rejected", undefined, "Duplikat");
    expect(ref.update).toHaveBeenLastCalledWith(expect.objectContaining({ rejectionReason: "Duplikat" }));
  });

  it("status di luar approved/rejected hanya memperbarui status", async () => {
    h.validateAdmin.mockResolvedValue({ success: true });
    const ref = docRef(true);
    useGem(ref);
    await adminUpdateGemStatusAction("g1", "pending" as never);
    const arg = ref.update.mock.calls[0][0];
    expect(arg.verifiedBy).toBeUndefined();
    expect(arg.rejectionReason).toBeUndefined();
  });

  it("gagal jika error", async () => {
    h.validateAdmin.mockResolvedValue({ success: true });
    const ref = docRef(true);
    ref.update.mockRejectedValue(new Error("x"));
    useGem(ref);
    expect((await adminUpdateGemStatusAction("g1", "approved")).message).toBe("Gagal mengubah status destinasi.");
  });
});

// ---------- statistik ----------
describe("getGemStatsAction", () => {
  const statDoc = (status: string, ratingAvg: number) => ({ data: () => ({ status, ratingAvg }) });
  const useStats = (docs: unknown[]) =>
    h.adminCollection.mockImplementation(() => ({ get: vi.fn().mockResolvedValue({ docs }) }));

  it("menghitung total, per status, dan rata-rata rating (dibulatkan 1 desimal)", async () => {
    useStats([
      statDoc("approved", 3),
      statDoc("approved", 4),
      statDoc("approved", 4),
      statDoc("approved", 0),
      statDoc("pending", 5),
      statDoc("rejected", 1),
    ]);
    const r = await getGemStatsAction();
    expect(r.success).toBe(true);
    expect(r.data).toEqual({ total: 6, approved: 4, pending: 1, rejected: 1, avgRating: 3.7 });
  });

  it("tanpa gem berating: rata-rata 0", async () => {
    useStats([statDoc("approved", 0)]);
    const r = await getGemStatsAction();
    expect(r.data?.avgRating).toBe(0);
  });

  it("gagal jika error", async () => {
    h.adminCollection.mockImplementation(() => {
      throw new Error("x");
    });
    const r = await getGemStatsAction();
    expect(r.success).toBe(false);
    expect(r.message).toBe("Gagal mengambil statistik.");
  });
});

// ---------- revalidasi cache ----------
describe("revalidateAllCacheAction", () => {
  it("ditolak jika bukan admin", async () => {
    h.validateAdmin.mockResolvedValue({ success: false, error: "Bukan admin" });
    expect((await revalidateAllCacheAction()).message).toBe("Bukan admin");
  });

  it("berhasil me-refresh semua tag", async () => {
    h.validateAdmin.mockResolvedValue({ success: true });
    const r = await revalidateAllCacheAction();
    expect(r.success).toBe(true);
    expect(h.revalidateTag).toHaveBeenCalledTimes(6);
  });

  it("gagal jika revalidateTag error", async () => {
    h.validateAdmin.mockResolvedValue({ success: true });
    h.revalidateTag.mockImplementation(() => {
      throw new Error("x");
    });
    const r = await revalidateAllCacheAction();
    expect(r.success).toBe(false);
    expect(r.message).toBe("Gagal me-refresh cache.");
  });
});

describe("revalidateSpecificCacheAction", () => {
  it("ditolak jika bukan admin", async () => {
    h.validateAdmin.mockResolvedValue({ success: false, error: "Bukan admin" });
    expect((await revalidateSpecificCacheAction("gems")).message).toBe("Bukan admin");
  });

  it.each([
    ["gems", "Cache destinasi berhasil di-refresh.", 3],
    ["reviews", "Cache ulasan berhasil di-refresh.", 1],
    ["stats", "Cache statistik berhasil di-refresh.", 2],
    ["users", "Cache pengguna berhasil di-refresh.", 1],
  ])("tipe %s", async (type, message, calls) => {
    h.validateAdmin.mockResolvedValue({ success: true });
    const r = await revalidateSpecificCacheAction(type as never);
    expect(r).toEqual({ success: true, message });
    expect(h.revalidateTag).toHaveBeenCalledTimes(calls);
  });

  it("tipe tidak valid", async () => {
    h.validateAdmin.mockResolvedValue({ success: true });
    const r = await revalidateSpecificCacheAction("lainnya" as never);
    expect(r.success).toBe(false);
    expect(r.message).toBe("Tipe cache tidak valid.");
  });

  it("gagal jika revalidateTag error", async () => {
    h.validateAdmin.mockResolvedValue({ success: true });
    h.revalidateTag.mockImplementation(() => {
      throw new Error("x");
    });
    const r = await revalidateSpecificCacheAction("gems");
    expect(r.success).toBe(false);
  });
});
