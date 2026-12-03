import { describe, it, expect } from "vitest";
import { ISLANDS, ISLAND_OPTIONS } from "@/types/firestore";

describe("types/firestore: konstanta pulau", () => {
  it("ISLAND_OPTIONS tidak memuat 'nusantara'", () => {
    expect(ISLANDS.some((i) => i.value === "nusantara")).toBe(true);
    expect(ISLAND_OPTIONS.some((i) => i.value === "nusantara")).toBe(false);
    expect(ISLAND_OPTIONS).toHaveLength(ISLANDS.length - 1);
  });
});
