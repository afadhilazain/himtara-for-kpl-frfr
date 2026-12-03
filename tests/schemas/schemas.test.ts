import { describe, it, expect } from "vitest";
import { loginSchema } from "@/schemas";

const input = { email: "a@b.com", password: "rahasia123" };

describe("loginSchema", () => {
  it("menerima input valid", () => {
    expect(loginSchema.safeParse(input).success).toBe(true);
  });
  it("menolak email tidak valid", () => {
    expect(loginSchema.safeParse({ ...input, email: "salah" }).success).toBe(false);
  });
  it("menolak password < 6 karakter", () => {
    expect(loginSchema.safeParse({ ...input, password: "123" }).success).toBe(false);
  });
});
