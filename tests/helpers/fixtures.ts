import { vi } from "vitest";

/** Timestamp Firestore yang sudah diserialisasi. */
export const ts = (s = 1) => ({ seconds: s, nanoseconds: 0 });

/** Dokumen gem (client SDK) dengan nilai default yang valid. */
export const gemDoc = (id: string, over: Record<string, unknown> = {}) => ({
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

/** Hasil query Firestore: { docs }. */
export const snap = (docs: unknown[]) => ({ docs });

/** Referensi dokumen Admin SDK dengan get/update/delete yang dapat diamati. */
export const docRef = (exists: boolean, data: Record<string, unknown> = {}, id = "g1") => ({
  get: vi.fn().mockResolvedValue({ exists, id, data: () => data }),
  update: vi.fn().mockResolvedValue(undefined),
  delete: vi.fn().mockResolvedValue(undefined),
});
