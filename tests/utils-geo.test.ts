import { describe, it, expect } from "vitest";
import { Timestamp } from "firebase/firestore";
import { cn, toDate, generateSearchKeywords, generateSearchTokens } from "@/lib/utils";
import {
  encodeGeohash,
  decodeGeohashBounds,
  getGeohashNeighbors,
  getGeohashPrecisionForRadius,
  getGeohashQueriesForRadius,
  calculateDistance,
  formatDistance,
  sortByDistance,
} from "@/lib/geo";

describe("utils: cn", () => {
  it("menggabungkan class dan mengabaikan nilai falsy", () => {
    expect(cn("a", false && "b", "c")).toBe("a c");
  });
  it("menyelesaikan konflik class Tailwind (yang terakhir menang)", () => {
    expect(cn("p-2", "p-4")).toBe("p-4");
  });
});

describe("utils: toDate", () => {
  it("mengubah Timestamp Firestore menjadi Date", () => {
    const d = toDate(new Timestamp(1700000000, 0));
    expect(d).toBeInstanceOf(Date);
    expect(d.getTime()).toBe(1700000000 * 1000);
  });
  it("mengubah SerializedTimestamp menjadi Date", () => {
    const d = toDate({ seconds: 1700000000, nanoseconds: 0 });
    expect(d.getTime()).toBe(1700000000 * 1000);
  });
});

describe("utils: kata kunci pencarian", () => {
  it("generateSearchKeywords: kata penuh dan prefix, kata 1 huruf dibuang", () => {
    const k = generateSearchKeywords("Pantai a Indah", undefined);
    expect(k).toEqual(expect.arrayContaining(["pa", "pantai", "indah"]));
    expect(k).not.toContain("a");
  });
  it("generateSearchKeywords: prefix maksimal 8 karakter", () => {
    const k = generateSearchKeywords("abcdefghijkl");
    expect(k).toContain("abcdefgh");
    expect(k).not.toContain("abcdefghi");
    expect(k).toContain("abcdefghijkl");
  });
  it("generateSearchTokens: query kosong atau spasi saja", () => {
    expect(generateSearchTokens("")).toEqual([]);
    expect(generateSearchTokens("   ")).toEqual([]);
  });
});

describe("geo: geohash", () => {
  it("encode lalu decode: titik berada di dalam bounding box", () => {
    const hash = encodeGeohash(-6.2, 106.8, 7);
    expect(hash).toHaveLength(7);
    const b = decodeGeohashBounds(hash);
    expect(-6.2).toBeGreaterThanOrEqual(b.minLat);
    expect(-6.2).toBeLessThanOrEqual(b.maxLat);
    expect(106.8).toBeGreaterThanOrEqual(b.minLng);
    expect(106.8).toBeLessThanOrEqual(b.maxLng);
  });

  it("presisi default 9", () => {
    expect(encodeGeohash(1, 1)).toHaveLength(9);
  });

  it("encode: titik di belahan bumi berbeda menghasilkan hash berbeda", () => {
    expect(encodeGeohash(-6.2, 106.8, 5)).not.toBe(encodeGeohash(40.7, -74, 5));
  });

  it("decode: karakter tidak valid diabaikan (hasil seluruh dunia)", () => {
    expect(decodeGeohashBounds("a")).toEqual({ minLat: -90, maxLat: 90, minLng: -180, maxLng: 180 });
  });

  it("decode: prefix yang lebih panjang menghasilkan kotak yang lebih kecil", () => {
    const short = decodeGeohashBounds("qqg");
    const long = decodeGeohashBounds("qqgu");
    expect(long.maxLat - long.minLat).toBeLessThan(short.maxLat - short.minLat);
  });

  it("neighbors: 9 sel (pusat + 8 tetangga) untuk titik di tengah peta", () => {
    const hash = encodeGeohash(-6.2, 106.8, 5);
    const n = getGeohashNeighbors(hash);
    expect(n).toHaveLength(9);
    expect(n[0]).toBe(hash);
    expect(new Set(n).size).toBe(9);
  });

  it("neighbors: sel di tepi peta melewatkan tetangga di luar batas", () => {
    const n = getGeohashNeighbors("z");
    expect(n).toContain("z");
    expect(n.length).toBeLessThan(9);
  });
});

describe("geo: presisi dan query radius", () => {
  it.each([
    [2000, 1],
    [500, 2],
    [100, 3],
    [20, 4],
    [10, 5],
    [1, 6],
    [0.2, 7],
  ])("radius %s km -> presisi %s", (radius, precision) => {
    expect(getGeohashPrecisionForRadius(radius)).toBe(precision);
  });

  it("getGeohashQueriesForRadius: rentang start..end+~ untuk tiap tetangga", () => {
    const q = getGeohashQueriesForRadius({ lat: -6.2, lng: 106.8 }, 10);
    expect(q).toHaveLength(9);
    for (const item of q) {
      expect(item.start).toHaveLength(5);
      expect(item.end).toBe(item.start + "~");
    }
  });
});

describe("geo: jarak", () => {
  it("calculateDistance: titik sama = 0 dan simetris", () => {
    const a = { lat: -6.2, lng: 106.8 };
    const b = { lat: -6.9, lng: 107.6 };
    expect(calculateDistance(a, a)).toBe(0);
    expect(calculateDistance(a, b)).toBeCloseTo(calculateDistance(b, a), 6);
  });

  it("formatDistance: meter di bawah 1 km, kilometer 1 desimal", () => {
    expect(formatDistance(0.5)).toBe("500 m");
    expect(formatDistance(0.04)).toBe("40 m");
    expect(formatDistance(1)).toBe("1.0 km");
    expect(formatDistance(5.26)).toBe("5.3 km");
  });

  it("sortByDistance: mengurutkan dari terdekat dan menambah properti distance", () => {
    const items = [
      { name: "jauh", c: { lat: -7.8, lng: 110.4 } },
      { name: "dekat", c: { lat: -6.21, lng: 106.81 } },
      { name: "sedang", c: { lat: -6.9, lng: 107.6 } },
    ];
    const sorted = sortByDistance(items, { lat: -6.2, lng: 106.8 }, (i) => i.c);
    expect(sorted.map((i) => i.name)).toEqual(["dekat", "sedang", "jauh"]);
    expect(sorted[0].distance).toBeLessThan(sorted[1].distance);
  });
});
