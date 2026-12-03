import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { SignJWT } from "jose";

describe("jwt", () => {
  const payload = { uid: "u1", role: "user" as const, email_verified: true };

  beforeEach(() => {
    vi.doUnmock("@/lib/auth/jwt");
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("sign lalu verify menghasilkan payload yang sama (secret dari env)", async () => {
    vi.stubEnv("JWT_SECRET", "rahasia-test");
    const jwt = await vi.importActual<typeof import("@/lib/auth/jwt")>("@/lib/auth/jwt");
    const token = await jwt.signAccessToken(payload);
    expect(token.split(".")).toHaveLength(3);
    const decoded = await jwt.verifyAccessToken(token);
    expect(decoded).toMatchObject(payload);
  });

  it("memakai secret default jika JWT_SECRET kosong", async () => {
    vi.stubEnv("JWT_SECRET", "");
    const jwt = await vi.importActual<typeof import("@/lib/auth/jwt")>("@/lib/auth/jwt");
    const token = await jwt.signAccessToken(payload);
    expect(await jwt.verifyAccessToken(token)).toMatchObject({ uid: "u1" });
  });

  it("verify mengembalikan null untuk token sampah", async () => {
    const jwt = await vi.importActual<typeof import("@/lib/auth/jwt")>("@/lib/auth/jwt");
    expect(await jwt.verifyAccessToken("bukan-token")).toBeNull();
  });

  it("verify mengembalikan null untuk token dengan secret berbeda", async () => {
    vi.stubEnv("JWT_SECRET", "rahasia-test");
    const jwt = await vi.importActual<typeof import("@/lib/auth/jwt")>("@/lib/auth/jwt");
    const forged = await new SignJWT({ uid: "u1" })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("15m")
      .sign(new TextEncoder().encode("secret-lain"));
    expect(await jwt.verifyAccessToken(forged)).toBeNull();
  });

  it("verify mengembalikan null untuk token kedaluwarsa", async () => {
    vi.stubEnv("JWT_SECRET", "rahasia-test");
    const jwt = await vi.importActual<typeof import("@/lib/auth/jwt")>("@/lib/auth/jwt");
    const expired = await new SignJWT({ uid: "u1" })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime(1)
      .sign(new TextEncoder().encode("rahasia-test"));
    expect(await jwt.verifyAccessToken(expired)).toBeNull();
  });
});
