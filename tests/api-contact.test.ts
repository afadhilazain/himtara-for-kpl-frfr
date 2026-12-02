import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

const h = vi.hoisted(() => {
  process.env.CONTACT_EMAIL = "kontak@hg.test";
  process.env.CONTACT_TO_EMAIL = "admin@hg.test";
  return { send: vi.fn() };
});

vi.mock("resend", () => ({
  Resend: class {
    emails = { send: h.send };
  },
}));

import { POST } from "@/app/api/contact/route";

const valid = { name: "Budi", email: "b@b.com", subject: "Halo", message: "Baris 1\nBaris 2" };

let ipCounter = 0;
const newIp = () => `10.0.0.${++ipCounter}`;

const post = (body: unknown, ip: string | null = newIp()) =>
  new NextRequest("http://localhost:3000/api/contact", {
    method: "POST",
    headers: ip ? { "x-forwarded-for": `${ip}, 1.1.1.1` } : {},
    body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  h.send.mockResolvedValue({});
});

afterEach(() => {
  vi.useRealTimers();
});

describe("POST /api/contact", () => {
  it("400 jika ada field yang kosong", async () => {
    const res = await POST(post({ ...valid, subject: "" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Semua field harus diisi" });
    expect(h.send).not.toHaveBeenCalled();
  });

  it("berhasil mengirim email dengan format yang benar", async () => {
    const res = await POST(post(valid));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    const arg = h.send.mock.calls[0][0];
    expect(arg.from).toBe("Hidden Gems Contact <kontak@hg.test>");
    expect(arg.to).toEqual(["admin@hg.test"]);
    expect(arg.subject).toBe("[Hidden Gems] Halo");
    expect(arg.replyTo).toBe("b@b.com");
    expect(arg.html).toContain("Baris 1<br/>Baris 2");
  });

  it("memakai 'unknown' jika header IP tidak ada", async () => {
    const res = await POST(post(valid, null));
    expect(res.status).toBe(200);
  });

  it("429 setelah 3 permintaan dari IP yang sama dalam 1 menit", async () => {
    const ip = newIp();
    expect((await POST(post(valid, ip))).status).toBe(200);
    expect((await POST(post(valid, ip))).status).toBe(200);
    expect((await POST(post(valid, ip))).status).toBe(200);
    const res = await POST(post(valid, ip));
    expect(res.status).toBe(429);
    expect((await res.json()).error).toMatch(/terlalu banyak permintaan/i);
  });

  it("batas diatur ulang setelah jendela 1 menit berlalu", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const ip = newIp();
    for (let i = 0; i < 3; i++) await POST(post(valid, ip));
    expect((await POST(post(valid, ip))).status).toBe(429);
    vi.setSystemTime(new Date("2026-01-01T00:01:01Z"));
    expect((await POST(post(valid, ip))).status).toBe(200);
  });

  it("500 jika pengiriman email gagal", async () => {
    h.send.mockRejectedValue(new Error("resend down"));
    const res = await POST(post(valid));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ success: false, error: "resend down" });
  });
});
