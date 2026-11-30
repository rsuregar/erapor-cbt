import { adaNative, ambilLokasiNative, isTauri, izinLokasiNative } from "@/lib/native";
import type { Lokasi } from "@erapor-cbt/exam-core";

/**
 * Posisi perangkat untuk ujian "di sekolah" (kontrak § Lokasi ujian).
 * - App Android: plugin native (UjianNativePlugin) yang juga melaporkan lokasi palsu dari OS.
 * - Exam Browser macOS (Tauri): CoreLocation native (`izin_lokasi_desktop` / `ambil_lokasi_desktop`),
 *   karena WKWebView di wry tidak mendukung prompt izin `navigator.geolocation`.
 * - Exam Browser Windows & PWA: Geolocation web dengan fallback akurasi standar untuk laptop tanpa GPS.
 */

export type GalatLokasi =
    | "DITOLAK"
    | "TIDAK_ADA"
    | "WAKTU_HABIS"
    | "TIDAK_DIDUKUNG";

export type PosisiDidapat = Lokasi & { pada: number };

let posisiTerakhirCache: PosisiDidapat | null = null;

/** Posisi terakhir yang berhasil dibaca di sesi ini (mis. saat Persiapan sebelum masuk Kerjakan). */
export function posisiTerakhirTersimpan(): PosisiDidapat | null {
    return posisiTerakhirCache;
}

/** Server menolak akurasi > 200 m; tetap kirim, tapi beri tahu murid lebih dulu. */
export const BATAS_AKURASI_M = 200;

function adalahTauriMacOs(): boolean {
    return (
        isTauri() &&
        typeof navigator !== "undefined" &&
        /Macintosh|Mac OS X/i.test(navigator.userAgent)
    );
}

function normalisasiKodeGalat(kode: unknown): GalatLokasi {
    return kode === "DITOLAK" ||
        kode === "TIDAK_ADA" ||
        kode === "WAKTU_HABIS" ||
        kode === "TIDAK_DIDUKUNG"
        ? kode
        : "TIDAK_ADA";
}

export function dukungLokasi(): boolean {
    return (
        adaNative() ||
        adalahTauriMacOs() ||
        (typeof navigator !== "undefined" && "geolocation" in navigator)
    );
}

function bacaGeolocationWeb(opsi: PositionOptions): Promise<PosisiDidapat> {
    return new Promise((selesai, gagal) => {
        navigator.geolocation.getCurrentPosition(
            (p) => {
                const hasil: PosisiDidapat = {
                    lat: p.coords.latitude,
                    lng: p.coords.longitude,
                    akurasi_m: Math.round(p.coords.accuracy),
                    palsu: false,
                    pada: Date.now(),
                };
                selesai(hasil);
            },
            (e) =>
                gagal(
                    galat(
                        e.code === e.PERMISSION_DENIED
                            ? "DITOLAK"
                            : e.code === e.TIMEOUT
                              ? "WAKTU_HABIS"
                              : "TIDAK_ADA",
                    ),
                ),
            opsi,
        );
    });
}

export async function ambilPosisi(
    opsi: { maksUmurMs?: number; batasMs?: number } = {},
): Promise<PosisiDidapat> {
    if (adaNative()) {
        try {
            const p = await ambilLokasiNative({
                maksUmurMs: opsi.maksUmurMs ?? 0,
                batasMs: opsi.batasMs ?? 20_000,
            });

            const hasil = { ...p, pada: Date.now() };
            posisiTerakhirCache = hasil;

            return hasil;
        } catch (e) {
            throw galat(normalisasiKodeGalat((e as { code?: string }).code));
        }
    }

    if (adalahTauriMacOs()) {
        try {
            const { invoke } = await import("@tauri-apps/api/core");
            const p = await invoke<Lokasi>("ambil_lokasi_desktop", {
                maksUmurMs: opsi.maksUmurMs ?? 0,
                batasMs: opsi.batasMs ?? 20_000,
            });
            const hasil = { ...p, pada: Date.now() };
            posisiTerakhirCache = hasil;

            return hasil;
        } catch (e) {
            throw galat(normalisasiKodeGalat(typeof e === "string" ? e : (e as { message?: string })?.message));
        }
    }

    if (!dukungLokasi()) {
        throw galat("TIDAK_DIDUKUNG");
    }

    const batasMs = opsi.batasMs ?? 20_000;
    const maksUmurMs = opsi.maksUmurMs ?? 0;
    try {
        const hasil = await bacaGeolocationWeb({
            enableHighAccuracy: true,
            timeout: Math.min(batasMs, 10_000),
            maximumAge: maksUmurMs,
        });
        posisiTerakhirCache = hasil;

        return hasil;
    } catch (e) {
        const kode = kodeGalatLokasi(e);
        if (kode === "DITOLAK" || kode === "TIDAK_DIDUKUNG") {
            throw e;
        }
        // Laptop/PC tanpa chip GPS sering gagal atau timeout pada `enableHighAccuracy: true`;
        // coba ulang dengan akurasi jaringan/Wi-Fi OS sebelum melaporkan gagal.
        const hasil = await bacaGeolocationWeb({
            enableHighAccuracy: false,
            timeout: batasMs,
            maximumAge: Math.max(maksUmurMs, 60_000),
        });
        posisiTerakhirCache = hasil;

        return hasil;
    }
}

/** 'granted' | 'denied' | 'prompt', atau null bila browser tidak memberi tahu (Safari lama). */
export async function izinLokasi(): Promise<PermissionState | null> {
    try {
        if (adaNative()) return await izinLokasiNative();
        if (adalahTauriMacOs()) {
            const { invoke } = await import("@tauri-apps/api/core");
            const st = await invoke<string>("izin_lokasi_desktop");
            return st === "granted" || st === "denied" || st === "prompt"
                ? st
                : null;
        }
        return (await navigator.permissions.query({ name: "geolocation" }))
            .state;
    } catch {
        return null;
    }
}

export const tanpaWaktu = ({
    lat,
    lng,
    akurasi_m,
    palsu,
}: PosisiDidapat): Lokasi => ({ lat, lng, akurasi_m, palsu });

function galat(kode: GalatLokasi) {
    return Object.assign(new Error(kode), { kode });
}

export function kodeGalatLokasi(e: unknown): GalatLokasi {
    return (e as { kode?: GalatLokasi })?.kode ?? "TIDAK_ADA";
}

/** Petunjuk membuka izin lokasi yang sudah ditolak — beda per platform. */
export function petunjukIzin(): string {
    if (adaNative())
        return "Buka Setelan → Aplikasi → CBT Al Akhyar → Izin → Lokasi → Izinkan. Pastikan Lokasi (GPS) di panel cepat menyala.";
    if (isTauri()) {
        if (adalahTauriMacOs())
            return "Buka Pengaturan Sistem → Privasi & Keamanan → Layanan Lokasi, nyalakan lalu izinkan untuk CBT Al Akhyar.";
        return "Buka Pengaturan Windows (Settings) → Privasi & keamanan → Lokasi, nyalakan Layanan lokasi dan aktifkan izin untuk aplikasi desktop.";
    }
    const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
    const maxTouch = typeof navigator !== "undefined" ? (navigator.maxTouchPoints ?? 0) : 0;
    if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouch > 1))
        return "Buka Pengaturan → Privasi & Keamanan → Layanan Lokasi, nyalakan, lalu izinkan untuk browser/aplikasi ini.";
    if (/Android/.test(ua))
        return "Ketuk ikon gembok/pengaturan di sebelah alamat, pilih Izin → Lokasi → Izinkan. Pastikan GPS (Lokasi) di panel cepat menyala.";

    return "Klik ikon gembok di sebelah alamat situs, izinkan Lokasi, lalu muat ulang halaman.";
}
