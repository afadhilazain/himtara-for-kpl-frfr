import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { sendContactAction } from "@/actions/contact";

const data = { name: "Budi", email: "b@b.com", subject: "Halo", message: "Pesan uji coba" };
const fetchMock = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("sendContactAction", () => {
  it("berhasil: mengirim POST ke /api/contact (URL default localhost)", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
    const r = await sendContactAction(data);
    expect(r).toEqual({ success: true, message: "Pesan berhasil dikirim!" });
    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:3000/api/contact",
      expect.objectContaining({ method: "POST", body: JSON.stringify(data) })
    );
  });

  it("memakai NEXT_PUBLIC_APP_URL jika tersedia", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.test");
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) });
    await sendContactAction(data);
    expect(fetchMock.mock.calls[0][0]).toBe("https://app.test/api/contact");
  });

  it("gagal: memakai pesan error dari server", async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: "Terlalu banyak permintaan" }) });
    const r = await sendContactAction(data);
    expect(r).toEqual({ success: false, message: "Terlalu banyak permintaan" });
  });

  it("gagal tanpa pesan dari server: pesan default", async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({}) });
    const r = await sendContactAction(data);
    expect(r.message).toBe("Gagal mengirim pesan");
  });

  it("gagal jika fetch error", async () => {
    fetchMock.mockRejectedValue(new Error("network"));
    const r = await sendContactAction(data);
    expect(r.success).toBe(false);
    expect(r.message).toMatch(/kesalahan/i);
  });
});
