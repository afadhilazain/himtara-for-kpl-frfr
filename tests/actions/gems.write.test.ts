// actions/gems.ts: menambah, mengubah, dan menghapus destinasi
import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  getDocs: vi.fn(),
  collection: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  orderBy: vi.fn(),
  limit: vi.fn(),
  adminCollection: vi.fn(),
  set: vi.fn(),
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
  createGemAction,
  updateGemAction,
  deleteGemAction,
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

describe("createGemAction", () => {
  const valid = {
    name: "Pantai Indah",
    description: "Pantai tersembunyi yang indah",
    island: "jawa" as const,
    coordinates: { lat: -6.2, lng: 106.8 },
    images: ["https://img/1.jpg"],
    submittedBy: "u1",
  };

  beforeEach(() => {
    h.adminCollection.mockImplementation(() => ({ doc: () => ({ id: "gem1", set: h.set }) }));
  });

  it("gagal jika belum login", async () => {
    h.validateActiveUser.mockResolvedValue({ success: false, error: "Belum login" });
    const r = await createGemAction(valid);
    expect(r.success).toBe(false);
    expect(r.message).toBe("Belum login");
    expect(h.set).not.toHaveBeenCalled();
  });

  it("memakai pesan default jika validator tidak memberi pesan", async () => {
    h.validateActiveUser.mockResolvedValue({ success: false });
    const r = await createGemAction(valid);
    expect(r.message).toBe("Anda harus login untuk menambahkan destinasi.");
  });

  it("gagal jika submittedBy bukan user yang login", async () => {
    h.validateActiveUser.mockResolvedValue({ success: true, user: { uid: "u2" } });
    const r = await createGemAction(valid);
    expect(r.success).toBe(false);
    expect(r.message).toMatch(/izin/i);
    expect(h.set).not.toHaveBeenCalled();
  });

  it("berhasil: status pending, ada geohash dan kata kunci pencarian", async () => {
    h.validateActiveUser.mockResolvedValue({ success: true, user: { uid: "u1" } });
    const r = await createGemAction(valid);
    expect(r.success).toBe(true);
    expect(r.data).toEqual({ id: "gem1" });
    const saved = h.set.mock.calls[0][0];
    expect(saved.status).toBe("pending");
    expect(saved.geohash).toHaveLength(9);
    expect(saved.searchKeywords).toContain("pantai");
  });

  it("gagal jika penyimpanan error", async () => {
    h.validateActiveUser.mockResolvedValue({ success: true, user: { uid: "u1" } });
    h.set.mockRejectedValueOnce(new Error("db"));
    const r = await createGemAction(valid);
    expect(r.success).toBe(false);
  });
});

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
