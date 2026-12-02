import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

type GM = typeof import("@/lib/google-maps");

// Modul menyimpan promise singleton, jadi setiap test memuat ulang modulnya.
const loadModule = async (): Promise<GM> => {
  vi.resetModules();
  return await import("@/lib/google-maps");
};

const makeGeocoder = (status: string, results: unknown[] | null) =>
  class {
    geocode(_req: unknown, cb: (r: unknown[] | null, s: string) => void) {
      cb(results, status);
    }
  };

const setWindow = (win: Record<string, unknown>) => vi.stubGlobal("window", win);

const setDocument = (doc: Record<string, unknown>) => vi.stubGlobal("document", doc);

beforeEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("isGoogleMapsLoaded", () => {
  it("false di lingkungan tanpa window (server)", async () => {
    const m = await loadModule();
    expect(m.isGoogleMapsLoaded()).toBe(false);
  });

  it("false jika window ada tetapi API belum dimuat", async () => {
    setWindow({});
    const m = await loadModule();
    expect(m.isGoogleMapsLoaded()).toBe(false);
  });

  it("true jika window.google.maps tersedia", async () => {
    setWindow({ google: { maps: {} } });
    const m = await loadModule();
    expect(m.isGoogleMapsLoaded()).toBe(true);
  });
});

describe("loadGoogleMaps", () => {
  it("langsung selesai jika API sudah dimuat", async () => {
    setWindow({ google: { maps: {} } });
    const m = await loadModule();
    await expect(m.loadGoogleMaps()).resolves.toBeUndefined();
  });

  it("memakai script yang sudah ada dan menunggu event load", async () => {
    let onLoad: (() => void) | undefined;
    setWindow({});
    setDocument({
      querySelector: () => ({ addEventListener: (_e: string, cb: () => void) => (onLoad = cb) }),
    });
    const m = await loadModule();
    const p = m.loadGoogleMaps();
    onLoad?.();
    await expect(p).resolves.toBeUndefined();
  });

  it("script sudah ada dan API selesai dimuat di antara dua pengecekan", async () => {
    // window.google bernilai kosong pada pengecekan pertama lalu tersedia pada pengecekan kedua
    let reads = 0;
    const win: Record<string, unknown> = {};
    Object.defineProperty(win, "google", {
      get: () => (++reads === 1 ? undefined : { maps: {} }),
    });
    setWindow(win);
    setDocument({ querySelector: () => ({ addEventListener: vi.fn() }) });
    const m = await loadModule();
    await expect(m.loadGoogleMaps()).resolves.toBeUndefined();
  });

  it("pemanggilan kedua memakai promise yang sama", async () => {
    setWindow({});
    setDocument({ querySelector: () => ({ addEventListener: vi.fn() }) });
    const m = await loadModule();
    const p1 = m.loadGoogleMaps();
    const p2 = m.loadGoogleMaps();
    expect(p2).toBe(p1);
  });

  it("menolak jika API key tidak dikonfigurasi", async () => {
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_MAPS_API_KEY", "");
    setWindow({});
    setDocument({ querySelector: () => null });
    const m = await loadModule();
    await expect(m.loadGoogleMaps()).rejects.toThrow("Google Maps API key is not configured");
  });

  it("membuat tag script baru dan selesai saat onload", async () => {
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_MAPS_API_KEY", "KEY123");
    const script: Record<string, unknown> = {};
    const append = vi.fn();
    setWindow({});
    setDocument({ querySelector: () => null, createElement: () => script, head: { appendChild: append } });
    const m = await loadModule();
    const p = m.loadGoogleMaps();
    expect(script.src).toBe("https://maps.googleapis.com/maps/api/js?key=KEY123&libraries=places");
    expect(script.async).toBe(true);
    expect(script.defer).toBe(true);
    expect(append).toHaveBeenCalledWith(script);
    (script.onload as () => void)();
    await expect(p).resolves.toBeUndefined();
  });

  it("menolak jika script gagal dimuat", async () => {
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_MAPS_API_KEY", "KEY123");
    const script: Record<string, unknown> = {};
    setWindow({});
    setDocument({ querySelector: () => null, createElement: () => script, head: { appendChild: vi.fn() } });
    const m = await loadModule();
    const p = m.loadGoogleMaps();
    (script.onerror as () => void)();
    await expect(p).rejects.toThrow("Failed to load Google Maps API");
  });
});

describe("geocodeAddress dan reverseGeocode", () => {
  const withGeocoder = (status: string, results: unknown[] | null) =>
    setWindow({ google: { maps: { Geocoder: makeGeocoder(status, results) } } });

  it("geocodeAddress: mengembalikan hasil pertama jika status OK", async () => {
    withGeocoder("OK", [{ formatted_address: "Jakarta" }, { formatted_address: "lain" }]);
    const m = await loadModule();
    await expect(m.geocodeAddress("Jakarta")).resolves.toEqual({ formatted_address: "Jakarta" });
  });

  it("geocodeAddress: null jika status bukan OK atau hasil kosong", async () => {
    withGeocoder("ZERO_RESULTS", []);
    let m = await loadModule();
    await expect(m.geocodeAddress("x")).resolves.toBeNull();
    withGeocoder("OK", []);
    m = await loadModule();
    await expect(m.geocodeAddress("x")).resolves.toBeNull();
    withGeocoder("OK", null);
    m = await loadModule();
    await expect(m.geocodeAddress("x")).resolves.toBeNull();
  });

  it("geocodeAddress: memuat API dulu jika belum tersedia", async () => {
    const win: Record<string, unknown> = {};
    setWindow(win);
    setDocument({
      querySelector: () => ({
        addEventListener: (_e: string, cb: () => void) => {
          win.google = { maps: { Geocoder: makeGeocoder("OK", [{ id: 1 }]) } };
          cb();
        },
      }),
    });
    const m = await loadModule();
    await expect(m.geocodeAddress("x")).resolves.toEqual({ id: 1 });
  });

  it("reverseGeocode: hasil pertama jika OK", async () => {
    withGeocoder("OK", [{ formatted_address: "Bandung" }]);
    const m = await loadModule();
    await expect(m.reverseGeocode(-6.9, 107.6)).resolves.toEqual({ formatted_address: "Bandung" });
  });

  it("reverseGeocode: null jika gagal", async () => {
    withGeocoder("ERROR", null);
    const m = await loadModule();
    await expect(m.reverseGeocode(0, 0)).resolves.toBeNull();
  });

  it("reverseGeocode: memuat API dulu jika belum tersedia", async () => {
    const win: Record<string, unknown> = {};
    setWindow(win);
    setDocument({
      querySelector: () => ({
        addEventListener: (_e: string, cb: () => void) => {
          win.google = { maps: { Geocoder: makeGeocoder("OK", [{ id: 2 }]) } };
          cb();
        },
      }),
    });
    const m = await loadModule();
    await expect(m.reverseGeocode(1, 1)).resolves.toEqual({ id: 2 });
  });
});

describe("konstanta peta", () => {
  it("pusat Indonesia dan opsi peta default", async () => {
    const m = await loadModule();
    expect(m.INDONESIA_CENTER).toEqual({ lat: -2.5489, lng: 118.0149 });
    expect(m.DEFAULT_MAP_OPTIONS).toMatchObject({ zoom: 5, mapTypeId: "roadmap", center: m.INDONESIA_CENTER });
  });
});
