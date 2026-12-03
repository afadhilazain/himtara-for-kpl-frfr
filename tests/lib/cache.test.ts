import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  unstableCache: vi.fn(),
  revalidateTag: vi.fn(),
}));

vi.mock("next/cache", () => ({
  unstable_cache: h.unstableCache,
  revalidateTag: h.revalidateTag,
}));

import {
  CACHE_TAGS,
  CACHE_DURATION,
  revalidateGemsCache,
  revalidateGemCache,
  revalidateReviewsCache,
  createCachedFunction,
} from "@/lib/cache";

beforeEach(() => {
  vi.resetAllMocks();
});

describe("cache", () => {
  it("tag dinamis", () => {
    expect(CACHE_TAGS.GEM_DETAIL("a1")).toBe("gem-a1");
    expect(CACHE_TAGS.GEM_REVIEWS("a1")).toBe("reviews-a1");
    expect(CACHE_DURATION.MEDIUM).toBe(300);
  });

  it("revalidateGemsCache: 4 tag", () => {
    revalidateGemsCache();
    expect(h.revalidateTag).toHaveBeenCalledTimes(4);
    expect(h.revalidateTag).toHaveBeenCalledWith("gems-list", "max");
  });

  it("revalidateGemCache: tag detail + 4 tag daftar", () => {
    revalidateGemCache("a1");
    expect(h.revalidateTag).toHaveBeenCalledTimes(5);
    expect(h.revalidateTag).toHaveBeenCalledWith("gem-a1", "max");
  });

  it("revalidateReviewsCache: 3 tag", () => {
    revalidateReviewsCache("a1");
    expect(h.revalidateTag).toHaveBeenCalledTimes(3);
    expect(h.revalidateTag).toHaveBeenCalledWith("reviews-a1", "max");
  });

  it("createCachedFunction: revalidate default 300 detik", () => {
    const fn = async () => 1;
    createCachedFunction(fn, ["k"], { tags: ["t"] });
    expect(h.unstableCache).toHaveBeenCalledWith(fn, ["k"], { tags: ["t"], revalidate: 300 });
  });

  it("createCachedFunction: revalidate khusus", () => {
    const fn = async () => 1;
    createCachedFunction(fn, ["k"], { tags: ["t"], revalidate: 10 });
    expect(h.unstableCache).toHaveBeenCalledWith(fn, ["k"], { tags: ["t"], revalidate: 10 });
  });
});
