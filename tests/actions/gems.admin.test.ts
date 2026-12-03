// actions/gems.ts: aksi admin, statistik, dan revalidasi cache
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

import { docRef } from "../helpers/fixtures";
import {
  adminApproveGemAction,
  adminRejectGemAction,
  adminUpdateGemStatusAction,
  getGemStatsAction,
  revalidateAllCacheAction,
  revalidateSpecificCacheAction,
} from "@/actions/gems";

const useGem = (ref: ReturnType<typeof docRef>) =>
  h.adminCollection.mockImplementation(() => ({ doc: () => ref }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  h.collection.mockReturnValue("col");
  h.where.mockImplementation((...a: unknown[]) => ({ t: "where", a }));
  h.orderBy.mockImplementation((...a: unknown[]) => ({ t: "orderBy", a }));
  h.limit.mockImplementation((...a: unknown[]) => ({ t: "limit", a }));
  h.query.mockImplementation((_q: unknown, ...c: unknown[]) => ({ c }));
});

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
