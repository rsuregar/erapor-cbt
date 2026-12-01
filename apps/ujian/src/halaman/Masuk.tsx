import { IndikatorKoneksi } from "@/komponen/IndikatorKoneksi";
import { Masukan } from "@/komponen/Masukan";
import { SpanduPembaruan, TombolCekPembaruan } from "@/komponen/SpanduPembaruan";
import { SpanduPwaDesktop } from "@/komponen/SpanduPwaDesktop";
import { PintasanUnduhApp, TautanUnduhApp } from "@/komponen/TautanUnduhApp";
import { Tombol } from "@/komponen/Tombol";
import { WEB_KHUSUS_IOS } from "@/lib/aksesWeb";
import { api, aturDemo, platform } from "@/lib/api";
import { bisaBukaPengaturanWifi, isNative, isShortcutPengawas, isTauri, keluarAplikasi, validasiPinPengawas, bukaPengaturanWifi } from "@/lib/native";
import { jenisPerangkat, standalone } from "@/lib/perangkat";
import { queryClient } from "@/lib/queryClient";
import { sesi } from "@/lib/sesi";
import { useOnline } from "@/lib/useOnline";
import { Capacitor } from "@capacitor/core";
import { GalatApi } from "@erapor-cbt/exam-core";
import { useMutation } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
    AlertCircle,
    ArrowRight,
    BookOpen,
    Eye,
    EyeOff,
    HelpCircle,
    IdCard,
    LockKeyhole,
    Power,
    ShieldCheck,
    Sparkles,
    Wifi,
    WifiOff,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { KartuStaging, LencanaStaging } from '@/komponen/PenandaStaging'

const PESAN_GALAT_KODE: Record<string, string> = {
    SESI_LAIN: "Akun ini sedang dipakai di perangkat lain. Satu akun hanya boleh masuk di satu perangkat. Minta pengawas mereset sesi akunmu bila itu bukan kamu.",
    JARINGAN: "Tidak tersambung ke server e-Rapor. Periksa internetmu lalu coba lagi.",
};

const PESAN_GALAT_STATUS: Record<number, string> = {
    401: "NIS atau kata sandi tidak cocok. Periksa lagi penulisannya, termasuk huruf besar dan kecil.",
    429: "Terlalu banyak percobaan masuk. Tunggu sekitar 1 menit lalu coba lagi.",
};

function uraikanPesanGalat(error: unknown): string | null {
    if (!error) return null;
    if (error instanceof GalatApi) {
        if (error.kode && PESAN_GALAT_KODE[error.kode]) {
            return error.message || PESAN_GALAT_KODE[error.kode];
        }
        if (error.status && PESAN_GALAT_STATUS[error.status]) {
            return PESAN_GALAT_STATUS[error.status];
        }
        if (error.status && error.status >= 500) {
            return "Server sedang sibuk. Tunggu sebentar lalu coba lagi.";
        }
        return error.message || "Belum bisa masuk. Coba lagi atau minta bantuan wali kelas.";
    }
    return "Belum bisa masuk. Coba lagi atau minta bantuan wali kelas.";
}

/** Masuk dengan akun e-Rapor murid (NIS/username + kata sandi). PRD M-01. */
export default function Masuk() {
    const navigate = useNavigate();
    const online = useOnline();
    const [nis, setNis] = useState("");
    const [sandi, setSandi] = useState("");
    const [lihat, setLihat] = useState(false);
    const [modalAdminKeluar, setModalAdminKeluar] = useState(false);
    const [pinPengawas, setPinPengawas] = useState("");
    const [galatPin, setGalatPin] = useState<string | null>(null);
    const [prosesTutupApp, setProsesTutupApp] = useState(false);
    const [membukaWifi, setMembukaWifi] = useState(false);
    const [galatWifi, setGalatWifi] = useState(false);
    const klikAdminRef = useRef(0);
    const timerKlikRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    // Cheatsheet Pengawas: Shortcut keyboard khusus proktor untuk membuka dialog keluar
    useEffect(() => {
        const tanganiKeydown = (e: KeyboardEvent) => {
            if (isShortcutPengawas(e)) {
                e.preventDefault();
                setModalAdminKeluar(true);
            }
        };

        window.addEventListener("keydown", tanganiKeydown);
        return () => window.removeEventListener("keydown", tanganiKeydown);
    }, []);

    // Cheatsheet Pengawas: 5x ketuk cepat pada logo / versi untuk proktor di layar sentuh
    const tanganiKlikRahasiaAdmin = () => {
        if (timerKlikRef.current) clearTimeout(timerKlikRef.current);
        timerKlikRef.current = setTimeout(() => {
            klikAdminRef.current = 0;
        }, 3000);

        klikAdminRef.current += 1;
        if (klikAdminRef.current >= 5) {
            klikAdminRef.current = 0;
            setModalAdminKeluar(true);
        }
    };

    const bukaWifi = async () => {
        setMembukaWifi(true);
        setGalatWifi(false);
        try {
            await bukaPengaturanWifi({ pulihkanKiosk: true });
        } catch {
            setGalatWifi(true);
        } finally {
            setMembukaWifi(false);
        }
    };

    const tanganiTutupAppPengawas = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        if (!validasiPinPengawas(pinPengawas)) {
            setGalatPin("PIN pengawas salah. Hubungi tim IT sekolah.");
            return;
        }
        setGalatPin(null);
        setProsesTutupApp(true);
        try {
            setModalAdminKeluar(false);
            await keluarAplikasi();
        } finally {
            setProsesTutupApp(false);
        }
    };

    const masuk = useMutation({
        mutationFn: () => {
            aturDemo(nis.trim() === "demo");
            return api.masuk(nis.trim(), sandi, { platform: platform(), versi_app: __VERSI_APP__ });
        },
        onSuccess: async ({ data }) => {
            const user = data.user
            queryClient.clear()
            await sesi.masuk(
                data.access_token,
                user?.name ?? null,
                data.uuid,
                user?.nis || nis.trim(),
                user?.kelas ?? null,
                user?.nisn ?? null,
                user?.avatar ?? null,
                user?.sekolah?.name ?? null,
            );
            await navigate({ to: "/" });
        },
    });

    // Token ditolak server: jelaskan kenapa murid kembali ke layar ini.
    const [keluarPaksa] = useState(() => sesi.lihatKeluarPaksa());
    useEffect(() => {
        sesi.hapusKeluarPaksa();
    }, []);

    // Setiap kegagalan harus terlihat: galat di luar GalatApi pun diberi pesan, bukan diam.
    const galat = uraikanPesanGalat(masuk.error);
    // Pesan galat lama hilang begitu murid memperbaiki isiannya.
    const ubahIsian = (atur: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
        atur(e.target.value);
        if (masuk.isError) masuk.reset();
    };

    const perluPasangIos = !isNative() && jenisPerangkat() === "ios" && !standalone();
    const blokirLoginSafariIos = WEB_KHUSUS_IOS && perluPasangIos;

    return (
        <main className="flex min-h-full flex-col bg-slate-50/70">
            {/* Header / Hero Section */}
            <section className="permukaan-gelap relative overflow-hidden rounded-b-[2rem] sm:rounded-b-[2.5rem] bg-gradient-to-br from-[#0B486F] via-[#006195] to-[#004B74] px-6 pb-24 pt-8 text-white shadow-lg">
                {/* Subtle Decorative Ambient Background */}
                <div
                    className="pointer-events-none absolute -right-16 -top-16 size-72 rounded-full bg-white/5 blur-3xl"
                    aria-hidden="true"
                />
                <div
                    className="pointer-events-none absolute -left-12 bottom-0 size-60 rounded-full bg-sky-400/10 blur-2xl"
                    aria-hidden="true"
                />

                <div className="relative mx-auto max-w-md">
                    {/* Top Bar: Brand Logo & Connection Badge */}
                    <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2 sm:gap-2.5">
                            <img
                                src="/brand/lockup-putih.png"
                                alt="Sekolah Islam Al Akhyar"
                                className="h-9 sm:h-10 w-auto drop-shadow-sm cursor-pointer select-none"
                                onClick={tanganiKlikRahasiaAdmin}
                                title="Sekolah Islam Al Akhyar"
                            />
                            <span
                                className="rounded-md bg-white/15 px-1.5 py-0.5 text-xs font-semibold text-sky-100 backdrop-blur-sm border border-white/10 select-none cursor-pointer"
                                onClick={tanganiKlikRahasiaAdmin}
                                title="Versi Aplikasi"
                            >
                                v{__VERSI_APP__}
                            </span>
                            <LencanaStaging />
                        </div>
                        <div className="flex items-center gap-2">
                            <IndikatorKoneksi online={online} tema="gelap" />
                        </div>
                    </div>

                    {/* Greeting Chip */}
                    <div className="mt-8 flex items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-sky-100 backdrop-blur-md border border-white/15">
                            <Sparkles className="size-3.5 text-amber-300" />
                            Assalamu&apos;alaikum
                        </span>
                    </div>

                    {/* Bold Brand Title */}
                    <h1 className="mt-2.5 font-display text-[32px] sm:text-[36px] font-extrabold tracking-tight leading-tight text-white drop-shadow-sm">
                        CBT Al Akhyar
                    </h1>

                    {/* Subtitle */}
                    <p className="mt-1.5 text-sm sm:text-body text-sky-50 leading-relaxed">
                        Masuk dengan akun e-Rapor untuk mulai ujian.
                    </p>

                    {/* Pintasan: gulir ke kartu unduh di bawah form */}
                    <PintasanUnduhApp className="mt-4" />
                </div>
            </section>

            {/* Login Card Form */}
            <div className="relative z-10 -mt-12 sm:-mt-14 flex-1 px-4 pb-10">
                <div className="mx-auto max-w-md">
                    <div className="mb-3 space-y-3 empty:hidden">
                        <KartuStaging />
                        <SpanduPwaDesktop />
                        <SpanduPembaruan />
                    </div>
                    {blokirLoginSafariIos ? (
                        <section
                            aria-labelledby="judul-pasang-ios"
                            className="space-y-4 rounded-lg border border-slate-100/80 bg-white p-6 sm:p-8 shadow-xl shadow-slate-900/10 ring-1 ring-black/5"
                        >
                            <div className="border-b border-slate-100 pb-4">
                                <h2 id="judul-pasang-ios" className="text-base font-bold text-ink">
                                    Pasang ke Layar Utama Dulu
                                </h2>
                                <p className="mt-1 text-sm text-slate-600 leading-relaxed">
                                    Di iPhone/iPad, data Safari dan ikon Layar Utama terpisah. Jangan masuk di Safari dulu agar sesi akun tidak terkunci perangkat lain.
                                </p>
                            </div>
                            <ol className="space-y-2.5 text-sm text-slate-700">
                                <li className="flex gap-2.5">
                                    <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-micro font-bold text-white">1</span>
                                    <span>Ketuk tombol <b>Bagikan</b> (kotak panah ke atas) di bilah Safari atau Chrome.</span>
                                </li>
                                <li className="flex gap-2.5">
                                    <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-micro font-bold text-white">2</span>
                                    <span>Pilih <b>Tambahkan ke Layar Utama</b>, lalu ketuk <b>Tambah</b>.</span>
                                </li>
                                <li className="flex gap-2.5">
                                    <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-micro font-bold text-white">3</span>
                                    <span>Buka aplikasi <b>CBT Al Akhyar</b> dari ikon di Layar Utama, lalu masuk dengan akunmu.</span>
                                </li>
                            </ol>
                            <Link
                                to="/panduan"
                                search={{ untuk: "ios" }}
                                className="flex min-h-11 items-center justify-between rounded-lg border border-primary/30 bg-primary-50/60 p-3 text-sm font-semibold text-primary transition hover:border-primary hover:bg-primary-50"
                            >
                                <span className="flex items-center gap-2">
                                    <BookOpen className="size-4 text-primary" />
                                    <span>Lihat panduan bergambar iPhone/iPad</span>
                                </span>
                                <ArrowRight className="size-3.5 opacity-60" />
                            </Link>
                        </section>
                    ) : (
                    <form
                        className="relative space-y-5 rounded-lg border border-slate-100/80 bg-white p-6 sm:p-8 shadow-xl shadow-slate-900/10 ring-1 ring-black/5 transition-all"
                        onSubmit={(e) => {
                            e.preventDefault();
                            masuk.mutate();
                        }}
                    >
                        {perluPasangIos && (
                            <div
                                role="alert"
                                className="flex items-start gap-2.5 rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-xs sm:text-sm text-amber-950"
                            >
                                <AlertCircle className="mt-0.5 size-4 shrink-0 text-amber-700" />
                                <div className="space-y-1">
                                    <p className="font-bold">Pasang ke Layar Utama sebelum Masuk</p>
                                    <p className="leading-relaxed">
                                        iPhone/iPad memisahkan penyimpanan Safari dan Layar Utama. Masuk dulu di Safari lalu buka dari ikon bisa memicu kunci sesi perangkat lain.{" "}
                                        <Link to="/panduan" search={{ untuk: "ios" }} className="font-bold underline">
                                            Lihat cara pasang
                                        </Link>
                                    </p>
                                </div>
                            </div>
                        )}
                        {/* Form Title Header */}
                        <div className="border-b border-slate-100 pb-4">
                            <h2 className="text-base font-bold text-ink">
                                Masuk Akun Murid
                            </h2>
                            <p className="mt-0.5 text-sm text-slate-600">
                                Pakai NIS dan kata sandi akun e-Rapor-mu
                            </p>
                        </div>

                        {/* Offline Warning Alert */}
                        {!online && (
                            <div
                                role="status"
                                className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-amber-100 p-3.5 text-sm text-amber-900"
                            >
                                <div className="flex flex-1 items-start gap-3">
                                    <WifiOff className="mt-0.5 size-4 shrink-0 text-amber-700" />
                                    <div className="space-y-0.5">
                                        <p className="font-bold">
                                            Perangkat sedang offline
                                        </p>
                                        <p className="leading-normal">
                                            Sambungkan perangkat ke Wi-Fi atau data seluler untuk masuk ke akun CBT.
                                        </p>
                                        {galatWifi && (
                                            <p className="pt-0.5 text-xs font-semibold text-coral-700">
                                                Tidak bisa membuka pengaturan Wi-Fi.
                                            </p>
                                        )}
                                    </div>
                                </div>
                                {bisaBukaPengaturanWifi() && (
                                    <Tombol
                                        type="button"
                                        varian="outline"
                                        ukuran="sm"
                                        disabled={membukaWifi}
                                        ikonKiri={<Wifi className="size-3.5" />}
                                        className="shrink-0 bg-white/90"
                                        onClick={() => void bukaWifi()}
                                    >
                                        {membukaWifi ? "Membuka…" : "Ganti Wi-Fi"}
                                    </Tombol>
                                )}
                            </div>
                        )}

                        {/* Input Fields */}
                        <div className="space-y-4">
                            <Masukan
                                label="NIS / Username"
                                placeholder="Masukkan NIS atau username"
                                ikonKiri={<IdCard className="size-5 text-slate-400" />}
                                autoComplete="username"
                                inputMode="text"
                                autoCapitalize="none"
                                value={nis}
                                onChange={ubahIsian(setNis)}
                                required
                            />

                            <Masukan
                                label="Kata Sandi"
                                placeholder="Masukkan kata sandi"
                                type={lihat ? "text" : "password"}
                                ikonKiri={<LockKeyhole className="size-5 text-slate-400" />}
                                autoComplete="current-password"
                                value={sandi}
                                onChange={ubahIsian(setSandi)}
                                required
                                akhiran={
                                    <button
                                        type="button"
                                        onClick={() => setLihat((v) => !v)}
                                        className="-mr-2 inline-flex size-11 items-center justify-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 active:scale-95"
                                        aria-label={
                                            lihat
                                                ? "Sembunyikan kata sandi"
                                                : "Tampilkan kata sandi"
                                        }
                                    >
                                        {lihat ? (
                                            <EyeOff className="size-5" />
                                        ) : (
                                            <Eye className="size-5" />
                                        )}
                                    </button>
                                }
                            />
                        </div>

                        {/* Error Alert Box */}
                        {galat && (
                            <div
                                role="alert"
                                className="flex items-start gap-2.5 rounded-lg border border-coral-200 bg-coral-50 p-3.5 text-sm text-coral-700"
                            >
                                <AlertCircle className="mt-0.5 size-4 shrink-0 text-coral-500" />
                                <span className="font-medium leading-normal">{galat}</span>
                            </div>
                        )}

                        {keluarPaksa && !galat && (
                            <div
                                role="alert"
                                className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900"
                            >
                                <AlertCircle className="mt-0.5 size-4 shrink-0 text-amber-600" />
                                <span className="font-medium leading-normal">
                                    Sesimu di perangkat ini sudah berakhir (mis. pengawas mereset sesi akunmu, atau sudah terlalu lama). Masuk lagi untuk melanjutkan.
                                </span>
                            </div>
                        )}

                        {/* Submit Button */}
                        <Tombol
                            type="submit"
                            ukuran="lg"
                            penuh
                            disabled={masuk.isPending}
                            className="h-12 shadow-md transition-all active:scale-[0.98]"
                        >
                            {masuk.isPending ? (
                                "Memeriksa akun…"
                            ) : (
                                <span className="flex items-center justify-center gap-2">
                                    <span>Masuk Ujian</span>
                                    <ArrowRight className="size-4 opacity-75" />
                                </span>
                            )}
                        </Tombol>

                        {/* Helper Notes */}
                        <div className="pt-1 text-center">
                            <p className="text-sm text-slate-600 flex items-center justify-center gap-1.5">
                                <HelpCircle className="size-4 text-slate-500 shrink-0" />
                                <span>Lupa kata sandi? Minta bantuan wali kelas.</span>
                            </p>
                        </div>

                        {/* Panduan Link Card - Hanya tampil di PWA Web (disembunyikan di aplikasi mobile native) */}
                        {!isNative() && (
                            <div className="border-t border-slate-100 pt-4">
                                <Link
                                    to="/panduan"
                                    className="flex min-h-11 items-center justify-between rounded-lg border border-slate-200/80 bg-slate-50/80 p-3 text-sm font-semibold text-primary transition hover:border-primary/40 hover:bg-primary-50/40"
                                >
                                    <span className="flex items-center gap-2">
                                        <BookOpen className="size-4 text-primary" />
                                        <span>Cara memasang aplikasi ujian</span>
                                    </span>
                                    <ArrowRight className="size-3.5 opacity-60" />
                                </Link>
                            </div>
                        )}

                        {/* Dev Demo Mode Helper */}
                        {(import.meta.env.DEV || import.meta.env.VITE_DEMO === "1") && (
                            <div className="rounded-lg border border-dashed border-sky-200 bg-sky-50/60 p-2.5 text-center text-micro text-sky-800">
                                <span className="font-semibold">Mode Demo Dev:</span> Isi username{" "}
                                <button
                                    type="button"
                                    onClick={() => {
                                        setNis("demo");
                                        setSandi("demo123");
                                    }}
                                    className="font-bold underline hover:text-sky-950"
                                >
                                    &quot;demo&quot;
                                </button>{" "}
                                (sandi bebas) untuk mencoba langsung.
                            </div>
                        )}
                    </form>
                    )}

                    {/* Tautan unduh aplikasi resmi sesuai perangkat (hanya web/PWA) */}
                    <TautanUnduhApp />

                    {/* Modern Security & School Trust Footer */}
                    <footer className="mt-8 space-y-2 text-center text-xs text-slate-600">
                        <div className="flex items-center justify-center gap-1.5">
                            <ShieldCheck className="size-3.5 text-green-600" />
                            <span>Koneksi aman e-Rapor &bull; Platform Ujian Resmi</span>
                        </div>
                        <div className="flex flex-wrap items-center justify-center gap-1.5">
                            <button
                                type="button"
                                onClick={tanganiKlikRahasiaAdmin}
                                className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-700 transition hover:bg-slate-200 select-none cursor-pointer"
                                title="Versi Aplikasi"
                            >
                                v{__VERSI_APP__}
                            </button>
                            <LencanaStaging />
                            <span>&bull;</span>
                            <span>
                                {isTauri()
                                    ? typeof navigator !== 'undefined' && /Macintosh|Mac OS X/i.test(navigator.userAgent)
                                        ? 'Exam Browser (macOS)'
                                        : 'Exam Browser (Windows)'
                                    : isNative()
                                      ? Capacitor.getPlatform() === 'ios'
                                          ? 'Aplikasi iOS'
                                          : 'Aplikasi Android'
                                      : 'Web PWA'}
                            </span>
                        </div>
                        <TombolCekPembaruan />
                        <p>
                            Yayasan Pendidikan Islam Al Akhyar &bull;{" "}
                            <span className="font-semibold text-primary">
                                Unggul &amp; Berakhlak
                            </span>
                        </p>
                    </footer>
                </div>
            </div>

            {/* Modal Pengawas: Tutup Aplikasi dengan PIN */}
            {modalAdminKeluar && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm animate-in fade-in">
                    <form
                        onSubmit={tanganiTutupAppPengawas}
                        className="w-full max-w-sm space-y-4 rounded-xl bg-white p-5 sm:p-6 shadow-2xl border border-slate-100 animate-in zoom-in-95"
                    >
                        <div className="flex size-11 items-center justify-center rounded-full bg-coral-100 text-coral-600">
                            <Power className="size-5" />
                        </div>
                        <div>
                            <span className="inline-block rounded bg-amber-100 px-2 py-0.5 text-xs font-bold uppercase tracking-wider text-amber-900">
                                Khusus Pengawas / Proktor
                            </span>
                            <h2 className="mt-1 text-base sm:text-lg font-bold text-ink">
                                Tutup Aplikasi CBT
                            </h2>
                            <p className="mt-1 text-sm text-slate-600 leading-relaxed">
                                Masukkan PIN Pengawas untuk menutup aplikasi dan membuka kembali akses desktop/perangkat.
                            </p>
                            <div className="mt-3 space-y-1.5 text-left">
                                <label className="text-xs font-semibold text-slate-700" htmlFor="pin-pengawas-masuk">
                                    PIN Pengawas
                                </label>
                                <input
                                    id="pin-pengawas-masuk"
                                    type="password"
                                    autoFocus
                                    value={pinPengawas}
                                    onChange={(e) => {
                                        setPinPengawas(e.target.value);
                                        setGalatPin(null);
                                    }}
                                    placeholder="Masukkan PIN pengawas..."
                                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-base text-slate-800 placeholder-slate-400 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                                />
                                {galatPin && (
                                    <p className="text-xs font-medium text-coral-700">{galatPin}</p>
                                )}
                            </div>
                        </div>
                        <div className="flex items-center justify-end gap-2.5 pt-1">
                            <Tombol
                                varian="outline"
                                ukuran="sm"
                                type="button"
                                onClick={() => {
                                    setModalAdminKeluar(false);
                                    setPinPengawas("");
                                    setGalatPin(null);
                                }}
                                disabled={prosesTutupApp}
                            >
                                Batal
                            </Tombol>
                            <Tombol
                                varian="danger"
                                ukuran="sm"
                                type="submit"
                                disabled={prosesTutupApp || !pinPengawas.trim()}
                            >
                                {prosesTutupApp ? "Menutup..." : "Tutup Aplikasi"}
                            </Tombol>
                        </div>
                    </form>
                </div>
            )}
        </main>
    );
}
