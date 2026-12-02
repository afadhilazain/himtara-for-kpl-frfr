import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  validateAdmin: vi.fn(),
  validateAuth: vi.fn(),
  adminCollection: vi.fn(),
}));

vi.mock("@/lib/auth/validate", () => ({
  validateAdmin: h.validateAdmin,
  validateAuth: h.validateAuth,
}));
vi.mock("@/lib/firebase/admin", () => ({ adminDb: { collection: h.adminCollection } }));
vi.mock("firebase-admin/firestore", () => ({ FieldValue: { serverTimestamp: () => "TS" } }));

import {
  getUsersAction,
  getUserByIdAction,
  updateUserRoleAction,
  updateUserStatusAction,
  getUserStatsAction,
  searchUsersAction,
} from "@/actions/users";

const udoc = (id: string, data: Record<string, unknown>) => ({ id, data: () => data });
const ADMIN_OK = { success: true, user: { uid: "adm", role: "admin" } };

const sample = () => [
  udoc("u1", {
    displayName: "Ani",
    email: "ani@x.com",
    role: "admin",
    status: "active",
    createdAt: { _seconds: 3, _nanoseconds: 0 },
    lastLoginAt: { seconds: 9, nanoseconds: 1 },
  }),
  udoc("u2", { displayName: "Budi", email: "budi@x.com", role: "user", status: "active", createdAt: null }),
  udoc("u3", {
    displayName: "Citra",
    email: "citra@x.com",
    role: "user",
    status: "banned",
    bannedAt: { _seconds: 5, _nanoseconds: 2 },
  }),
  udoc("u4", { role: "user", status: "active" }), // tanpa nama dan email
];

const useUsers = (docs: unknown[]) =>
  h.adminCollection.mockReturnValue({ get: vi.fn().mockResolvedValue({ docs }) });

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("getUsersAction", () => {
  it("ditolak jika bukan admin", async () => {
    h.validateAdmin.mockResolvedValue({ success: false, error: "Bukan admin" });
    const r = await getUsersAction();
    expect(r).toEqual({ success: false, message: "Bukan admin" });
  });

  it("mengembalikan semua user dengan timestamp diserialisasi", async () => {
    h.validateAdmin.mockResolvedValue(ADMIN_OK);
    useUsers(sample());
    const r = await getUsersAction();
    expect(r.success).toBe(true);
    expect(r.data?.pagination).toEqual({ page: 1, pageSize: 20, totalCount: 4, hasMore: false });
    const ani = r.data?.data.find((u) => u.uid === "u1");
    expect(ani?.createdAt).toEqual({ seconds: 3, nanoseconds: 0 });
    expect(ani?.lastLoginAt).toEqual({ seconds: 9, nanoseconds: 1 });
    const citra = r.data?.data.find((u) => u.uid === "u3");
    expect(citra?.bannedAt).toEqual({ seconds: 5, nanoseconds: 2 });
    const budi = r.data?.data.find((u) => u.uid === "u2");
    expect(budi?.createdAt).toBeUndefined();
  });

  it("filter role dan status", async () => {
    h.validateAdmin.mockResolvedValue(ADMIN_OK);
    useUsers(sample());
    const byRole = await getUsersAction({ role: "admin" });
    expect(byRole.data?.data.map((u) => u.uid)).toEqual(["u1"]);
    const byStatus = await getUsersAction({ status: "banned" });
    expect(byStatus.data?.data.map((u) => u.uid)).toEqual(["u3"]);
  });

  it("pencarian nama/email (tidak peka huruf besar) dan abaikan query kosong", async () => {
    h.validateAdmin.mockResolvedValue(ADMIN_OK);
    useUsers(sample());
    const byName = await getUsersAction({ searchQuery: "BUD" });
    expect(byName.data?.data.map((u) => u.uid)).toEqual(["u2"]);
    const byEmail = await getUsersAction({ searchQuery: "citra@" });
    expect(byEmail.data?.data.map((u) => u.uid)).toEqual(["u3"]);
    const blank = await getUsersAction({ searchQuery: "   " });
    expect(blank.data?.data).toHaveLength(4);
  });

  it("urut displayName ascending dan descending", async () => {
    h.validateAdmin.mockResolvedValue(ADMIN_OK);
    useUsers(sample());
    const asc = await getUsersAction({ sortBy: "displayName", sortOrder: "asc" });
    expect(asc.data?.data.map((u) => u.displayName)).toEqual([undefined, "Ani", "Budi", "Citra"]);
    const desc = await getUsersAction({ sortBy: "displayName", sortOrder: "desc" });
    expect(desc.data?.data.map((u) => u.displayName)).toEqual(["Citra", "Budi", "Ani", undefined]);
  });

  it("paginasi", async () => {
    h.validateAdmin.mockResolvedValue(ADMIN_OK);
    useUsers(sample());
    const r = await getUsersAction({ sortBy: "displayName", sortOrder: "asc" }, { page: 2, pageSize: 2 });
    expect(r.data?.data.map((u) => u.displayName)).toEqual(["Budi", "Citra"]);
    expect(r.data?.pagination).toEqual({ page: 2, pageSize: 2, totalCount: 4, hasMore: false });
    const p1 = await getUsersAction({ sortBy: "displayName", sortOrder: "asc" }, { page: 1, pageSize: 2 });
    expect(p1.data?.pagination.hasMore).toBe(true);
  });

  it("gagal jika Firestore error", async () => {
    h.validateAdmin.mockResolvedValue(ADMIN_OK);
    h.adminCollection.mockImplementation(() => {
      throw new Error("x");
    });
    const r = await getUsersAction();
    expect(r.success).toBe(false);
    expect(r.message).toBe("Gagal mengambil data pengguna.");
  });
});

describe("getUserByIdAction", () => {
  const useOne = (exists: boolean, data: Record<string, unknown> = {}) =>
    h.adminCollection.mockReturnValue({
      doc: () => ({ get: vi.fn().mockResolvedValue({ exists, id: "u5", data: () => data }) }),
    });

  it("ditolak jika belum login", async () => {
    h.validateAuth.mockResolvedValue({ success: false, error: "Harus login" });
    expect((await getUserByIdAction("u5")).message).toBe("Harus login");
  });

  it("ditolak jika bukan admin dan bukan diri sendiri", async () => {
    h.validateAuth.mockResolvedValue({ success: true, user: { uid: "u1", role: "user" } });
    const r = await getUserByIdAction("u5");
    expect(r.success).toBe(false);
    expect(r.message).toMatch(/tidak memiliki izin/i);
  });

  it("user boleh melihat dirinya sendiri", async () => {
    h.validateAuth.mockResolvedValue({ success: true, user: { uid: "u5", role: "user" } });
    useOne(true, { displayName: "Eko", createdAt: { _seconds: 1, _nanoseconds: 0 } });
    const r = await getUserByIdAction("u5");
    expect(r.success).toBe(true);
    expect(r.data?.uid).toBe("u5");
    expect(r.data?.createdAt).toEqual({ seconds: 1, nanoseconds: 0 });
  });

  it("admin boleh melihat user lain", async () => {
    h.validateAuth.mockResolvedValue({ success: true, user: { uid: "adm", role: "admin" } });
    useOne(true, { displayName: "Eko" });
    expect((await getUserByIdAction("u5")).success).toBe(true);
  });

  it("pengguna tidak ditemukan", async () => {
    h.validateAuth.mockResolvedValue({ success: true, user: { uid: "adm", role: "admin" } });
    useOne(false);
    expect((await getUserByIdAction("u5")).message).toBe("Pengguna tidak ditemukan.");
  });

  it("gagal jika error", async () => {
    h.validateAuth.mockResolvedValue({ success: true, user: { uid: "adm", role: "admin" } });
    h.adminCollection.mockImplementation(() => {
      throw new Error("x");
    });
    expect((await getUserByIdAction("u5")).message).toBe("Gagal mengambil data pengguna.");
  });
});

describe("updateUserRoleAction", () => {
  const useRef = (exists: boolean) => {
    const ref = { get: vi.fn().mockResolvedValue({ exists }), update: vi.fn().mockResolvedValue(undefined) };
    h.adminCollection.mockReturnValue({ doc: () => ref });
    return ref;
  };

  it("ditolak jika bukan admin", async () => {
    h.validateAdmin.mockResolvedValue({ success: false, error: "Bukan admin" });
    expect((await updateUserRoleAction("u5", "admin")).message).toBe("Bukan admin");
  });

  it("admin tidak boleh mengubah role sendiri", async () => {
    h.validateAdmin.mockResolvedValue(ADMIN_OK);
    const r = await updateUserRoleAction("adm", "user");
    expect(r.message).toMatch(/tidak dapat mengubah role sendiri/i);
  });

  it("pengguna tidak ditemukan", async () => {
    h.validateAdmin.mockResolvedValue(ADMIN_OK);
    useRef(false);
    expect((await updateUserRoleAction("u5", "admin")).message).toBe("Pengguna tidak ditemukan.");
  });

  it("berhasil mengubah role", async () => {
    h.validateAdmin.mockResolvedValue(ADMIN_OK);
    const ref = useRef(true);
    const r = await updateUserRoleAction("u5", "admin");
    expect(r.success).toBe(true);
    expect(ref.update).toHaveBeenCalledWith({ role: "admin", updatedAt: "TS" });
  });

  it("gagal jika error", async () => {
    h.validateAdmin.mockResolvedValue(ADMIN_OK);
    const ref = useRef(true);
    ref.update.mockRejectedValue(new Error("x"));
    expect((await updateUserRoleAction("u5", "admin")).message).toBe("Gagal memperbarui role pengguna.");
  });
});

describe("updateUserStatusAction", () => {
  const useRef = (exists: boolean) => {
    const ref = { get: vi.fn().mockResolvedValue({ exists }), update: vi.fn().mockResolvedValue(undefined) };
    h.adminCollection.mockReturnValue({ doc: () => ref });
    return ref;
  };

  it("ditolak jika bukan admin", async () => {
    h.validateAdmin.mockResolvedValue({ success: false, error: "Bukan admin" });
    expect((await updateUserStatusAction("u5", "banned")).message).toBe("Bukan admin");
  });

  it("admin tidak boleh mengubah status sendiri", async () => {
    h.validateAdmin.mockResolvedValue(ADMIN_OK);
    expect((await updateUserStatusAction("adm", "banned")).message).toMatch(/status akun sendiri/i);
  });

  it("pengguna tidak ditemukan", async () => {
    h.validateAdmin.mockResolvedValue(ADMIN_OK);
    useRef(false);
    expect((await updateUserStatusAction("u5", "banned")).message).toBe("Pengguna tidak ditemukan.");
  });

  it("memblokir dengan alasan", async () => {
    h.validateAdmin.mockResolvedValue(ADMIN_OK);
    const ref = useRef(true);
    const r = await updateUserStatusAction("u5", "banned", "Spam");
    expect(r.message).toBe("Pengguna berhasil diblokir.");
    expect(ref.update).toHaveBeenCalledWith({ status: "banned", updatedAt: "TS", banReason: "Spam", bannedAt: "TS" });
  });

  it("memblokir tanpa alasan: tidak menyimpan banReason", async () => {
    h.validateAdmin.mockResolvedValue(ADMIN_OK);
    const ref = useRef(true);
    await updateUserStatusAction("u5", "banned");
    expect(ref.update).toHaveBeenCalledWith({ status: "banned", updatedAt: "TS" });
  });

  it("mengaktifkan kembali", async () => {
    h.validateAdmin.mockResolvedValue(ADMIN_OK);
    useRef(true);
    const r = await updateUserStatusAction("u5", "active");
    expect(r.message).toBe("Pengguna berhasil diaktifkan kembali.");
  });

  it("gagal jika error", async () => {
    h.validateAdmin.mockResolvedValue(ADMIN_OK);
    const ref = useRef(true);
    ref.update.mockRejectedValue(new Error("x"));
    expect((await updateUserStatusAction("u5", "banned")).message).toBe("Gagal memperbarui status pengguna.");
  });
});

describe("getUserStatsAction", () => {
  it("ditolak jika bukan admin", async () => {
    h.validateAdmin.mockResolvedValue({ success: false, error: "Bukan admin" });
    expect((await getUserStatsAction()).message).toBe("Bukan admin");
  });

  it("menghitung statistik", async () => {
    h.validateAdmin.mockResolvedValue(ADMIN_OK);
    useUsers(sample());
    const r = await getUserStatsAction();
    expect(r.data).toEqual({ total: 4, admins: 1, users: 3, active: 3, banned: 1 });
  });

  it("gagal jika error", async () => {
    h.validateAdmin.mockResolvedValue(ADMIN_OK);
    h.adminCollection.mockImplementation(() => {
      throw new Error("x");
    });
    expect((await getUserStatsAction()).message).toBe("Gagal mengambil statistik pengguna.");
  });
});

describe("searchUsersAction", () => {
  const useSearch = (docs: unknown[]) =>
    h.adminCollection.mockReturnValue({
      orderBy: () => ({ limit: () => ({ get: vi.fn().mockResolvedValue({ docs }) }) }),
    });

  it("ditolak jika bukan admin", async () => {
    h.validateAdmin.mockResolvedValue({ success: false, error: "Bukan admin" });
    expect((await searchUsersAction("ani")).message).toBe("Bukan admin");
  });

  it("query minimal 2 karakter", async () => {
    h.validateAdmin.mockResolvedValue(ADMIN_OK);
    expect((await searchUsersAction("a")).message).toMatch(/minimal 2 karakter/i);
    expect((await searchUsersAction("")).success).toBe(false);
  });

  it("mencari berdasarkan nama/email dan membatasi jumlah hasil", async () => {
    h.validateAdmin.mockResolvedValue(ADMIN_OK);
    useSearch(sample());
    const byName = await searchUsersAction("ani");
    expect(byName.data?.map((u) => u.uid)).toEqual(["u1"]);
    const byDomain = await searchUsersAction("x.com", 2);
    expect(byDomain.data).toHaveLength(2);
  });

  it("gagal jika error", async () => {
    h.validateAdmin.mockResolvedValue(ADMIN_OK);
    h.adminCollection.mockImplementation(() => {
      throw new Error("x");
    });
    expect((await searchUsersAction("ani")).message).toBe("Gagal mencari pengguna.");
  });
});
