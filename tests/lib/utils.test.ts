import { describe, it, expect } from "vitest";
import { Timestamp } from "firebase/firestore";
import { cn, toDate, generateSearchKeywords, generateSearchTokens } from "@/lib/utils";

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

describe("utils: batas pencarian", () => {
  it("generateSearchTokens: kosong jika query < 2 karakter", () => {
    expect(generateSearchTokens("a")).toEqual([]);
  });
  it("generateSearchTokens: huruf kecil, buang simbol dan token 1 huruf", () => {
    expect(generateSearchTokens("Pantai-Indah x")).toEqual(["pantai", "indah"]);
  });
  it("generateSearchTokens: maksimal 30 token", () => {
    const q = Array.from({ length: 40 }, (_, i) => `kata${i}`).join(" ");
    expect(generateSearchTokens(q)).toHaveLength(30);
  });
  it("generateSearchKeywords: mengabaikan teks undefined", () => {
    expect(generateSearchKeywords(undefined, "ab")).toEqual(["ab"]);
  });
  it("generateSearchKeywords: maksimal 50 keyword", () => {
    const text = Array.from({ length: 30 }, (_, i) => `kata${i}xyz`).join(" ");
    expect(generateSearchKeywords(text).length).toBeLessThanOrEqual(50);
  });
});
