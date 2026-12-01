import { FotoMurid } from '@/komponen/FotoMurid'
import { IndikatorKoneksi } from '@/komponen/IndikatorKoneksi'
import { Lencana, type NadaLencana } from '@/komponen/Lencana'
import { SpanduOffline } from '@/komponen/SpanduOffline'
import { SpanduPembaruan, TombolCekPembaruan } from '@/komponen/SpanduPembaruan'
import { SpanduPwaDesktop } from '@/komponen/SpanduPwaDesktop'
import { Tombol } from '@/komponen/Tombol'
import { api } from '@/lib/api'
import { bersihkanArsipKadaluarsa, daftarArsipJawaban, type ArsipJawaban } from '@/lib/arsipJawaban'
import { isNative, isShortcutPengawas, isTauri, keluarAplikasi, validasiPinPengawas } from '@/lib/native'
import { queryClient } from '@/lib/queryClient'
import { sesi } from '@/lib/sesi'
import { daftarOutboxTertunda, sinkronSemuaTertunda, type HasilSinkronItem, type OutboxTertunda } from '@/lib/sinkronLokal'
import { durasiTenang, hariTanggal, jamMenit, tanggalGanda, tanggalKunciWita } from '@/lib/tanggal'
import { daftarUjian } from '@/lib/ujian'
import { useOnline } from '@/lib/useOnline'
import { cn } from '@/lib/utils'
import { Capacitor } from '@capacitor/core'
import type { UjianRingkas } from '@erapor-cbt/exam-core'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import {
    AlertTriangle,
    ArrowRight,
    BookOpenCheck,
    CalendarClock,
    CheckCircle2,
    ChevronRight,
    Clock,
    CloudOff,
    FileCheck2,
    Info,
    ListChecks,
    Loader2,
    Lock,
    LogOut,
    MapPin,
    Power,
    RefreshCw,
    ShieldAlert,
    Smartphone,
    Sparkles,
    Trophy,
    X,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { LencanaStaging } from '@/komponen/PenandaStaging'

const STATUS: Record<UjianRingkas['status'], [string, NadaLencana]> = {
    belum_mulai: ['Belum dikerjakan', 'neutral'],
    mengerjakan: ['Sedang dikerjakan', 'amber'],
    terkunci: ['Terkunci', 'red'],
    menunggu_sinkron: ['Menunggu sinkron', 'sky'],
    selesai: ['Selesai', 'green'],
}

type KategoriTab = 'Semua' | 'Hari Ini' | 'Mendatang' | 'Riwayat'

export function kelompokkan(daftar: UjianRingkas[], sekarang: number): Record<'Hari Ini' | 'Mendatang' | 'Riwayat', UjianRingkas[]> {
    const hasil: Record<'Hari Ini' | 'Mendatang' | 'Riwayat', UjianRingkas[]> = { 'Hari Ini': [], Mendatang: [], Riwayat: [] }
    const hariIniWita = tanggalKunciWita(sekarang)

    for (const u of daftar) {
        const buka = Date.parse(u.dibuka_pada)
        const tutup = Date.parse(u.ditutup_pada) + u.tambahan_waktu_menit * 60_000
        const hariBukaWita = tanggalKunciWita(u.dibuka_pada)
        const masihAktif = u.status === 'mengerjakan' || u.status === 'terkunci' || u.status === 'menunggu_sinkron'

        if (u.status === 'selesai' || (!masihAktif && tutup < sekarang)) {
            hasil.Riwayat.push(u)
        } else if (masihAktif || buka <= sekarang || hariBukaWita === hariIniWita) {
            hasil['Hari Ini'].push(u)
        } else {
            hasil.Mendatang.push(u)
        }
    }
    hasil.Riwayat.reverse()

    return hasil
}

/** Dashboard utama ujian murid (PRD M-02). */
export default function Beranda() {
    const navigate = useNavigate()
    const online = useOnline()
    const [tabAktif, setTabAktif] = useState<KategoriTab>('Semua')
    const [modalKeluarAkun, setModalKeluarAkun] = useState(false)
    const [prosesKeluarAkun, setProsesKeluarAkun] = useState(false)
    const [modalProfilMurid, setModalProfilMurid] = useState(false)
    const [ujianInfoEligible, setUjianInfoEligible] = useState<UjianRingkas | null>(null)
    // Modal khusus pengawas: tutup aplikasi ke OS (butuh PIN)
    const [modalPengawasKeluar, setModalPengawasKeluar] = useState(false)
    const [pinPengawas, setPinPengawas] = useState('')
    const [galatPin, setGalatPin] = useState<string | null>(null)
    const [prosesTutupApp, setProsesTutupApp] = useState(false)
    const [outboxTertunda, setOutboxTertunda] = useState<OutboxTertunda[]>([])
    const [arsipByAttempt, setArsipByAttempt] = useState<Map<number, ArsipJawaban>>(() => new Map())
    const [sedangSinkronLokal, setSedangSinkronLokal] = useState(false)
    const [hasilSinkronLokal, setHasilSinkronLokal] = useState<HasilSinkronItem[] | null>(null)
    const sinkronBerjalanRef = useRef(false)

    // networkMode always: offline tetap menjalankan queryFn, yang jatuh ke salinan lokal
    // staleTime 60_000: data dianggap segar selama 1 menit, tidak refetch saat berpindah ke/dari dashboard
    const uuidMurid = sesi.uuid()
    const ujian = useQuery({
        queryKey: ['ujian', uuidMurid],
        queryFn: daftarUjian,
        staleTime: 60_000,
        gcTime: 10 * 60_000,
        refetchInterval: 60_000,
        networkMode: 'always',
    })

    const refetchUjianRef = useRef(ujian.refetch)
    refetchUjianRef.current = ujian.refetch

    const muatArsipLokal = useCallback(async () => {
        await bersihkanArsipKadaluarsa().catch(() => undefined)
        const arsip = await daftarArsipJawaban().catch(() => [])
        setArsipByAttempt(new Map(arsip.map((a) => [a.attemptId, a])))
    }, [])

    const jalankanSinkronLokal = useCallback(async () => {
        const daftar = await daftarOutboxTertunda()
        setOutboxTertunda(daftar)
        if (daftar.length === 0 || (typeof navigator !== 'undefined' && !navigator.onLine) || sinkronBerjalanRef.current) {
            return
        }
        sinkronBerjalanRef.current = true
        setSedangSinkronLokal(true)
        try {
            const hasil = await sinkronSemuaTertunda()
            setHasilSinkronLokal(hasil)
            const sisa = await daftarOutboxTertunda()
            setOutboxTertunda(sisa)
            await muatArsipLokal()
            if (hasil.some((h) => h.terkirim > 0 || h.status === 'terkirim' || h.status === 'sebagian_ditolak')) {
                void refetchUjianRef.current()
            }
        } finally {
            sinkronBerjalanRef.current = false
            setSedangSinkronLokal(false)
        }
    }, [muatArsipLokal])

    useEffect(() => {
        void muatArsipLokal()
        void jalankanSinkronLokal()
    }, [muatArsipLokal, jalankanSinkronLokal])

    // Tersambung lagi: segarkan daftar HANYA saat transisi dari offline ke online (bukan tiap render/mount)
    const prevOnlineRef = useRef(online)
    useEffect(() => {
        if (!prevOnlineRef.current && online) {
            void ujian.refetch()
            void jalankanSinkronLokal()
        }
        prevOnlineRef.current = online
    }, [online, ujian, jalankanSinkronLokal])

    // Hitung mundur realtime setiap 1 detik
    const [sekarang, setSekarang] = useState(Date.now())
    useEffect(() => {
        const t = setInterval(() => setSekarang(Date.now()), 1000)

        return () => clearInterval(t)
    }, [])

    // Shortcut keyboard pengawas + tombol Escape untuk menutup dialog
    useEffect(() => {
        const tanganiKeydown = (e: KeyboardEvent) => {
            if (isShortcutPengawas(e)) {
                e.preventDefault()
                setModalPengawasKeluar(true)
            } else if (e.key === 'Escape') {
                if (ujianInfoEligible) setUjianInfoEligible(null)
                else if (modalProfilMurid) setModalProfilMurid(false)
                else if (modalKeluarAkun) setModalKeluarAkun(false)
                else if (modalPengawasKeluar) setModalPengawasKeluar(false)
            }
        }

        window.addEventListener('keydown', tanganiKeydown)
        return () => window.removeEventListener('keydown', tanganiKeydown)
    }, [ujianInfoEligible, modalProfilMurid, modalKeluarAkun, modalPengawasKeluar])

    const daftarSemua = ujian.data?.data ?? []
    const kelompok = kelompokkan(daftarSemua, sekarang)
    const murid = daftarSemua[0]?.murid
    const nama = murid?.nama ?? sesi.nama()
    const nis = murid?.nis ?? sesi.nis()
    const kelas = murid?.kelas ?? sesi.kelas()
    const nisn = murid?.nisn ?? sesi.nisn()
    const foto = murid?.foto ?? sesi.foto()
    const sekolah = murid?.sekolah ?? sesi.sekolah()
    const tertundaByUjian = new Map(outboxTertunda.map((o) => [o.ujianId, o]))
    const totalJawabanTertunda = outboxTertunda.reduce((n, o) => n + o.jumlahTertunda, 0)
    const hasilDitolak = (hasilSinkronLokal ?? []).filter((h) => h.ditolak.length > 0)
    const hasilPerangkatLain = (hasilSinkronLokal ?? []).filter((h) => h.status === 'perangkat_lain')
    const hasilGalat = (hasilSinkronLokal ?? []).filter((h) => h.status === 'galat')
    const totalTerkirimBeranda = (hasilSinkronLokal ?? []).reduce((n, h) => n + h.terkirim, 0)
    const adaTerkirimSelesai = (hasilSinkronLokal ?? []).some((h) => h.status === 'terkirim')

    // Sinkronkan data profil terbaru dari API ke sesi penyimpanan lokal
    useEffect(() => {
        if (murid) {
            void sesi.perbaruiProfil({
                nama: murid.nama,
                nis: murid.nis,
                kelas: murid.kelas,
                nisn: murid.nisn,
                foto: murid.foto,
                sekolah: murid.sekolah,
            })
        }
    }, [murid])

    const daftarFilter =
        tabAktif === 'Semua'
            ? daftarSemua
            : tabAktif === 'Hari Ini'
              ? kelompok['Hari Ini']
              : tabAktif === 'Mendatang'
                ? kelompok.Mendatang
                : kelompok.Riwayat

    const tanganiKeluarAkun = async () => {
        setProsesKeluarAkun(true)
        try {
            await api.keluar().catch(() => undefined)
            await sesi.keluar().catch(() => undefined)
            queryClient.clear()
            setModalKeluarAkun(false)
            await navigate({ to: '/masuk' })
        } finally {
            setProsesKeluarAkun(false)
        }
    }

    const tanganiTutupAppPengawas = async (e?: React.FormEvent) => {
        if (e) e.preventDefault()
        if (!validasiPinPengawas(pinPengawas)) {
            setGalatPin('PIN Pengawas salah. Hubungi proctor / tim IT.')
            return
        }
        setGalatPin(null)
        setProsesTutupApp(true)
        try {
            setModalPengawasKeluar(false)
            await keluarAplikasi()
        } finally {
            setProsesTutupApp(false)
        }
    }

    return (
        <div className="min-h-full bg-slate-50/70 pb-16">
            {/* Header / Hero Section */}
            <header className="permukaan-gelap relative overflow-hidden rounded-b-[1.75rem] sm:rounded-b-[2.5rem] bg-gradient-to-br from-[#0B486F] via-[#006195] to-[#004B74] px-3.5 pt-4 pb-12 text-white shadow-lg sm:px-6 sm:pt-6 sm:pb-16">
                {/* Decorative Ambient Backgrounds */}
                <div className="pointer-events-none absolute -right-20 -top-20 size-80 rounded-full bg-white/5 blur-3xl" aria-hidden="true" />
                <div className="pointer-events-none absolute -left-16 bottom-0 size-72 rounded-full bg-sky-400/10 blur-2xl" aria-hidden="true" />

                <div className="relative mx-auto max-w-3xl space-y-4 sm:space-y-5">
                    {/* Top Bar: Brand, Status, Actions */}
                    <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3 sm:pb-4">
                        <div className="flex items-center gap-2 sm:gap-2.5">
                            <img src="/brand/lockup-putih.png" alt="Al Akhyar" className="h-7 sm:h-9 w-auto drop-shadow-sm" />
                            <span className="rounded-md bg-white/15 px-1.5 py-0.5 text-xs font-semibold text-sky-100 backdrop-blur-sm border border-white/10">
                                v{__VERSI_APP__}
                            </span>
                            {/* Layar sempit: kepala penuh; garis atas & lencana di kaki tetap menandai staging. */}
                            <LencanaStaging className="hidden sm:inline-flex" />
                        </div>

                        <div className="flex items-center gap-1.5 sm:gap-2">
                            <IndikatorKoneksi online={online} tema="gelap" />

                            <button
                                className="inline-flex size-11 items-center justify-center rounded-xl bg-white/10 text-white backdrop-blur-sm transition hover:bg-white/20 active:scale-95"
                                aria-label="Segarkan data ujian"
                                title="Segarkan data"
                                onClick={() => ujian.refetch()}
                            >
                                <RefreshCw className={cn('size-4', ujian.isFetching && 'animate-spin motion-reduce:animate-none')} />
                            </button>

                            <button
                                className="inline-flex size-11 items-center justify-center rounded-xl bg-white/10 text-white backdrop-blur-sm transition hover:bg-white/20 active:scale-95"
                                aria-label="Keluar dari akun murid"
                                title="Keluar akun"
                                onClick={() => setModalKeluarAkun(true)}
                            >
                                <LogOut className="size-4" />
                            </button>
                        </div>
                    </div>

                    {/* Student Identity & Greeting */}
                    <div className="flex items-center justify-between gap-3 pt-0.5">
                        <div className="min-w-0 space-y-0.5 sm:space-y-1">
                            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-semibold text-sky-100 backdrop-blur-md border border-white/15">
                                <Sparkles className="size-3 text-amber-300" />
                                <span>{tanggalGanda(new Date(sekarang))}</span>
                            </div>
                            <h1 className="font-display text-lg sm:text-2xl lg:text-3xl font-extrabold tracking-tight text-white drop-shadow-sm truncate">
                                {nama ? `Assalamu'alaikum, ${nama.split(' ')[0]}` : "Assalamu'alaikum"}
                            </h1>
                            <p className="text-xs text-sky-100 truncate flex items-center gap-2">
                                <span>Pusat Ujian Digital (CBT) Al Akhyar</span>
                                <button
                                    type="button"
                                    onClick={() => setModalProfilMurid(true)}
                                    className="sm:hidden font-semibold text-amber-300 underline underline-offset-2 hover:text-white cursor-pointer"
                                >
                                    {kelas ? `(${kelas})` : '(Data Murid)'}
                                </button>
                            </p>
                        </div>

                        <button
                            type="button"
                            onClick={() => setModalProfilMurid(true)}
                            className="group flex shrink-0 items-center gap-2 rounded-xl bg-white/10 p-1.5 sm:p-2.5 backdrop-blur-md border border-white/15 transition hover:bg-white/20 active:scale-95 text-left focus:outline-none focus:ring-2 focus:ring-white/40 cursor-pointer"
                            aria-label="Buka data lengkap murid"
                            title="Klik untuk melihat data lengkap murid"
                        >
                            <FotoMurid nama={murid?.nama ?? nama ?? 'Murid'} foto={foto} ukuran="sm" className="ring-2 ring-white/60 bg-white transition group-hover:scale-105" />
                            <div className="hidden sm:block pr-1 text-left">
                                <p className="text-xs font-bold leading-tight text-white line-clamp-1 group-hover:text-sky-100">
                                    {murid?.nama ?? nama ?? 'Murid'}
                                </p>
                                <p className="text-xs text-sky-100 mt-0.5 flex items-center gap-1.5">
                                    <span>{nis ? `NIS: ${nis}` : 'Peserta Ujian'}</span>
                                    {kelas && (
                                        <span className="rounded bg-white/20 px-1.5 py-0.2 text-[10px] font-bold text-sky-100 border border-white/10">
                                            {kelas}
                                        </span>
                                    )}
                                    <ChevronRight className="size-3 text-sky-200 transition-transform group-hover:translate-x-0.5" />
                                </p>
                            </div>
                        </button>
                    </div>

                    {/* Ringkasan angka (bukan tombol — penyaringan cukup lewat tab di bawah). */}
                    <dl className="grid grid-cols-3 gap-2 sm:gap-3">
                        {[
                            { label: 'Hari ini', count: kelompok['Hari Ini'].length, icon: BookOpenCheck },
                            { label: 'Mendatang', count: kelompok.Mendatang.length, icon: CalendarClock },
                            { label: 'Selesai', count: kelompok.Riwayat.length, icon: Trophy },
                        ].map((item) => (
                            <div key={item.label} className="relative overflow-hidden rounded-lg border border-white/15 bg-white/10 p-2.5 text-white backdrop-blur-md sm:p-3.5">
                                <item.icon className="pointer-events-none absolute -bottom-2 -right-2 size-12 text-white/[0.14] sm:size-14" aria-hidden="true" />
                                <dt className="relative text-xs font-semibold text-sky-100">{item.label}</dt>
                                <dd className="relative mt-1 text-xl font-black leading-none sm:text-2xl">{item.count}</dd>
                            </div>
                        ))}
                    </dl>
                </div>
            </header>

            {/* Main Content Area */}
            <main className="relative z-10 -mt-5 sm:-mt-7 mx-auto max-w-3xl space-y-3.5 sm:space-y-4 px-3 sm:px-4">
                <SpanduPwaDesktop />
                <SpanduPembaruan />

                {/* Offline Warning Banner */}
                {(!online || ujian.data?.dariCache) && (
                    <SpanduOffline pada={ujian.data?.pada}>
                        Ujian yang sudah diunduh ke perangkat ini tetap dapat dikerjakan secara offline.
                    </SpanduOffline>
                )}

                {outboxTertunda.length > 0 && (
                    <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-950 shadow-xs space-y-2">
                        <div className="flex items-start gap-2.5">
                            <CloudOff className="mt-0.5 size-5 shrink-0 text-amber-700" />
                            <div className="min-w-0 flex-1 space-y-1">
                                <p className="font-bold">
                                    {totalJawabanTertunda > 0
                                        ? `Ada ${totalJawabanTertunda} jawaban offline belum terkirim ke server`
                                        : 'Ada pengumpulan ujian offline yang menunggu dikirim'}
                                </p>
                                <p className="text-xs text-amber-900">
                                    Ujian: {outboxTertunda.map((o) => o.namaUjian).join(', ')}. Jangan hapus data aplikasi sebelum semua terkirim.
                                </p>
                            </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 pl-7">
                            <Tombol
                                ukuran="sm"
                                disabled={!online || sedangSinkronLokal}
                                onClick={() => void jalankanSinkronLokal()}
                                ikonKiri={sedangSinkronLokal ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
                            >
                                {sedangSinkronLokal ? 'Mengirim…' : online ? 'Kirim Sekarang' : 'Menunggu Internet'}
                            </Tombol>
                            {outboxTertunda.length === 1 && (
                                <Link
                                    to="/kerjakan/$attemptId"
                                    params={{ attemptId: outboxTertunda[0].attemptId }}
                                    className="inline-flex min-h-9 items-center rounded-lg border border-amber-300 bg-white px-3 text-xs font-bold text-amber-900 hover:bg-amber-100/60"
                                >
                                    Buka Layar Pengumpulan
                                </Link>
                            )}
                        </div>
                    </div>
                )}

                {outboxTertunda.length === 0 && hasilDitolak.length > 0 && (
                    <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-coral-200 bg-coral-50 p-3.5 text-sm text-coral-800 shadow-xs">
                        <AlertTriangle className="mt-0.5 size-5 shrink-0 text-coral-600" />
                        <div className="min-w-0 flex-1 space-y-1">
                            <p className="font-bold">Sebagian jawaban offline ditolak server</p>
                            {hasilDitolak.map((h) => (
                                <p key={h.attemptId} className="text-xs">
                                    <b>{h.namaUjian}</b>: {h.ditolak.length} jawaban tidak diterima ({[...new Set(h.ditolak.map((d) => d.alasan))].join(', ')}). Segera lapor pengawas.
                                </p>
                            ))}
                        </div>
                        <button
                            type="button"
                            aria-label="Tutup pemberitahuan jawaban ditolak"
                            onClick={() => setHasilSinkronLokal(null)}
                            className="-m-1 inline-flex size-8 items-center justify-center rounded-md text-coral-600 hover:bg-coral-100"
                        >
                            <X className="size-4" />
                        </button>
                    </div>
                )}

                {hasilPerangkatLain.length > 0 && (
                    <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-coral-200 bg-coral-50 p-3.5 text-sm text-coral-800 shadow-xs">
                        <Lock className="mt-0.5 size-5 shrink-0 text-coral-600" />
                        <div className="min-w-0 flex-1 text-xs space-y-1">
                            <p className="text-sm font-bold">Ujian dibuka di perangkat lain</p>
                            <p>
                                Jawaban offline untuk {hasilPerangkatLain.map((h) => h.namaUjian).join(', ')} tidak dapat dikirim karena sesi diambil perangkat lain. Hubungi pengawas.
                            </p>
                        </div>
                        <button
                            type="button"
                            aria-label="Tutup pemberitahuan"
                            onClick={() => setHasilSinkronLokal(null)}
                            className="-m-1 inline-flex size-8 items-center justify-center rounded-md text-coral-600 hover:bg-coral-100"
                        >
                            <X className="size-4" />
                        </button>
                    </div>
                )}

                {hasilGalat.length > 0 && (
                    <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-coral-200 bg-coral-50 p-3.5 text-sm text-coral-800 shadow-xs">
                        <AlertTriangle className="mt-0.5 size-5 shrink-0 text-coral-600" />
                        <div className="min-w-0 flex-1 text-xs space-y-1">
                            <p className="text-sm font-bold">Pengiriman jawaban offline belum berhasil</p>
                            {hasilGalat.map((h) => (
                                <p key={h.attemptId}>
                                    <b>{h.namaUjian}</b>: {h.pesan || 'Hubungi pengawas sebelum meninggalkan ruangan.'}
                                </p>
                            ))}
                        </div>
                        <button
                            type="button"
                            aria-label="Tutup pemberitahuan galat"
                            onClick={() => setHasilSinkronLokal(null)}
                            className="-m-1 inline-flex size-8 items-center justify-center rounded-md text-coral-600 hover:bg-coral-100"
                        >
                            <X className="size-4" />
                        </button>
                    </div>
                )}

                {outboxTertunda.length === 0 && hasilDitolak.length === 0 && hasilPerangkatLain.length === 0 && hasilGalat.length === 0 && (totalTerkirimBeranda > 0 || adaTerkirimSelesai) && (
                    <div role="status" className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-800 shadow-xs">
                        <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" />
                        <p className="min-w-0 flex-1 font-semibold">
                            {totalTerkirimBeranda > 0
                                ? `${totalTerkirimBeranda} jawaban offline berhasil dikirim ke server.`
                                : 'Pengumpulan ujian offline berhasil dikirim ke server.'}
                        </p>
                        <button
                            type="button"
                            aria-label="Tutup pemberitahuan"
                            onClick={() => setHasilSinkronLokal(null)}
                            className="-m-1 inline-flex size-8 items-center justify-center rounded-md text-emerald-700 hover:bg-emerald-100"
                        >
                            <X className="size-4" />
                        </button>
                    </div>
                )}

                {/* Full-width Balanced Filter Tabs Navigation */}
                <div role="tablist" aria-label="Saring ujian" className="grid grid-cols-4 gap-1 rounded-lg bg-white p-1 shadow-sm border border-slate-200/80">
                    {[
                        { id: 'Semua', label: 'Semua', count: daftarSemua.length },
                        { id: 'Hari Ini', label: 'Hari Ini', count: kelompok['Hari Ini'].length },
                        { id: 'Mendatang', label: 'Mendatang', count: kelompok.Mendatang.length },
                        { id: 'Riwayat', label: 'Selesai', count: kelompok.Riwayat.length },
                    ].map((tab) => {
                        const aktif = tabAktif === tab.id

                        return (
                            <button
                                key={tab.id}
                                type="button"
                                role="tab"
                                aria-selected={aktif}
                                aria-controls="daftar-ujian"
                                onClick={() => setTabAktif(tab.id as KategoriTab)}
                                className={cn(
                                    'flex min-h-11 items-center justify-center gap-1 rounded-md px-1 text-xs font-bold transition-all sm:text-sm',
                                    aktif
                                        ? 'bg-primary text-white shadow-sm shadow-primary/20'
                                        : 'text-slate-600 hover:bg-slate-100/70 hover:text-ink',
                                )}
                            >
                                <span className="truncate">{tab.label}</span>
                                <span
                                    className={cn(
                                        'hidden rounded-full px-1.5 py-0.5 text-micro font-extrabold leading-none sm:inline-block',
                                        aktif ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700',
                                    )}
                                >
                                    {tab.count}
                                </span>
                            </button>
                        )
                    })}
                </div>

                {/* Loading Skeleton */}
                {ujian.isPending && <Kerangka />}

                {/* Error Banner */}
                {ujian.isError && (
                    <div className="flex items-center justify-between rounded-lg border border-coral-200 bg-coral-50 p-3 text-xs sm:text-sm font-medium text-coral-700">
                        <span>{ujian.error.message}</span>
                        <Tombol varian="outline" ukuran="sm" onClick={() => ujian.refetch()}>
                            Coba lagi
                        </Tombol>
                    </div>
                )}

                {/* Exam List */}
                {!ujian.isPending && daftarFilter.length > 0 && (
                    <div id="daftar-ujian" role="tabpanel" className="space-y-3">
                        {daftarFilter.map((u) => (
                            <KartuUjian
                                key={u.id}
                                ujian={u}
                                sekarang={sekarang}
                                riwayat={tabAktif === 'Riwayat' || u.status === 'selesai'}
                                tertundaLokal={tertundaByUjian.get(u.id)}
                                arsipLokal={u.attempt_id ? arsipByAttempt.get(u.attempt_id) : undefined}
                                onInfoEligible={setUjianInfoEligible}
                            />
                        ))}
                    </div>
                )}

                {/* Empty State */}
                {!ujian.isPending && daftarFilter.length === 0 && (
                    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white py-10 px-4 text-center shadow-sm">
                        <div className="flex size-12 items-center justify-center rounded-lg bg-primary-50 text-primary mb-2.5">
                            <CalendarClock className="size-6" />
                        </div>
                        <h2 className="text-sm sm:text-base font-bold text-ink">Tidak ada ujian di tab ini</h2>
                        <p className="mt-1 max-w-sm text-sm text-slate-600">
                            {tabAktif === 'Hari Ini'
                                ? 'Tidak ada ujian yang dijadwalkan untuk hari ini. Silakan cek tab Mendatang atau Selesai.'
                                : 'Jadwal ujian yang ditetapkan guru akan tampil otomatis di sini.'}
                        </p>
                        {tabAktif !== 'Semua' && (
                            <button
                                type="button"
                                onClick={() => setTabAktif('Semua')}
                                className="mt-2 inline-flex min-h-11 items-center text-sm font-bold text-primary hover:underline"
                            >
                                Lihat semua jadwal ujian &rarr;
                            </button>
                        )}
                    </div>
                )}

                {/* Device & Security Guide Banner - Hanya di PWA Web (disembunyikan di native app) */}
                {!isNative() && (
                    <Link
                        to="/panduan"
                        className="group flex items-center gap-3 rounded-lg border border-slate-200/90 bg-gradient-to-r from-sky-50/60 via-white to-white p-3 shadow-sm transition hover:border-primary/40 hover:shadow-md active:scale-[0.99]"
                    >
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-white shadow-sm transition-transform group-hover:scale-105">
                            <Smartphone className="size-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                            <span className="block font-bold text-ink text-xs sm:text-sm group-hover:text-primary transition-colors">
                                Panduan Perangkat &amp; Kunci Layar
                            </span>
                            <span className="block text-xs text-slate-600 mt-0.5 line-clamp-1 sm:line-clamp-none">
                                Petunjuk instalasi aplikasi ujian, izin lokasi, dan mode aman proktor
                            </span>
                        </span>
                        <ChevronRight className="size-4 text-slate-500 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                    </Link>
                )}

                {/* Footer Informasi Versi Aplikasi */}
                <footer className="pt-4 pb-2 text-center space-y-1 text-slate-600 text-xs">
                    <div className="flex flex-wrap items-center justify-center gap-1.5">
                        <span className="font-semibold text-slate-700">CBT Al Akhyar</span>
                        <span>&bull;</span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">
                            v{__VERSI_APP__}
                        </span>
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
                    <p>Yayasan Pendidikan Islam Al Akhyar</p>
                </footer>
            </main>

            {/* Modal Konfirmasi Keluar Akun Murid (Tetap di dalam Kios) */}
            {modalKeluarAkun && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm animate-in fade-in">
                    <div className="w-full max-w-sm space-y-4 rounded-xl bg-white p-5 sm:p-6 shadow-2xl border border-slate-100 animate-in zoom-in-95">
                        <div className="flex size-11 items-center justify-center rounded-full bg-slate-100 text-slate-700">
                            <LogOut className="size-5" />
                        </div>
                        <div>
                            <h2 className="text-base sm:text-lg font-bold text-ink">Keluar dari akun?</h2>
                            <p className="mt-1 text-sm text-slate-600 leading-relaxed">
                                Kamu akan keluar dari akun ini dan kembali ke halaman Masuk. Aplikasi tetap dalam mode aman.
                            </p>
                        </div>
                        {outboxTertunda.length > 0 && (
                            <div role="alert" className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-700" />
                                <p>
                                    Masih ada{' '}
                                    <b>{totalJawabanTertunda > 0 ? `${totalJawabanTertunda} jawaban offline` : 'pengumpulan ujian offline'}</b>{' '}
                                    yang belum terkirim di perangkat ini. Sebaiknya tekan <b>Kirim Sekarang</b> terlebih dahulu agar jawaban masuk ke server.
                                </p>
                            </div>
                        )}
                        <div className="flex items-center justify-end gap-2.5 pt-1">
                            <Tombol varian="outline" ukuran="sm" onClick={() => setModalKeluarAkun(false)} disabled={prosesKeluarAkun}>
                                Batal
                            </Tombol>
                            <Tombol varian="danger" ukuran="sm" onClick={tanganiKeluarAkun} disabled={prosesKeluarAkun}>
                                {prosesKeluarAkun ? 'Memproses…' : 'Keluar Akun'}
                            </Tombol>
                        </div>
                    </div>
                </div>
            )}
            {/* Modal Data Lengkap Murid */}
            {modalProfilMurid && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm animate-in fade-in"
                    onClick={() => setModalProfilMurid(false)}
                >
                    <div
                        className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl border border-slate-100 animate-in zoom-in-95"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* Header Gradien dengan Identitas Murid */}
                        <div className="relative bg-gradient-to-br from-[#0B486F] via-[#006195] to-[#004B74] px-5 pt-6 pb-5 text-white">
                            <button
                                type="button"
                                onClick={() => setModalProfilMurid(false)}
                                className="absolute right-3.5 top-3.5 inline-flex size-8 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20 active:scale-95 transition"
                                aria-label="Tutup modal"
                            >
                                <X className="size-4" />
                            </button>

                            <div className="flex items-center gap-3.5">
                                <FotoMurid
                                    nama={murid?.nama ?? nama ?? 'Murid'}
                                    foto={foto}
                                    ukuran="lg"
                                    className="size-16 ring-4 ring-white/30 bg-white shadow-md text-xl"
                                />
                                <div className="min-w-0 pr-6">
                                    <div className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-semibold text-sky-100 backdrop-blur-sm border border-white/10 mb-1">
                                        <Sparkles className="size-3 text-amber-300" />
                                        <span>Peserta Ujian CBT</span>
                                    </div>
                                    <h2 className="text-lg font-extrabold leading-tight tracking-tight text-white line-clamp-2">
                                        {murid?.nama ?? nama ?? 'Murid'}
                                    </h2>
                                    <p className="text-xs text-sky-100 mt-0.5">
                                        {sekolah ?? 'Sekolah Islam Al Akhyar'}
                                    </p>
                                </div>
                            </div>
                        </div>

                        {/* Rincian Lengkap Data Murid */}
                        <div className="p-5 sm:p-6 space-y-4">
                            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 space-y-3">
                                {/* Nama Lengkap */}
                                <div className="flex items-start justify-between gap-3 text-sm">
                                    <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider shrink-0 mt-0.5">
                                        Nama Lengkap
                                    </span>
                                    <span className="font-bold text-slate-800 text-right">
                                        {murid?.nama ?? nama ?? '-'}
                                    </span>
                                </div>

                                <div className="h-px bg-slate-200/70" />

                                {/* NIS */}
                                <div className="flex items-center justify-between gap-3 text-sm">
                                    <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                                        NIS
                                    </span>
                                    <span className="font-mono font-bold text-primary text-base">
                                        {nis || '-'}
                                    </span>
                                </div>

                                <div className="h-px bg-slate-200/70" />

                                {/* Kelas Saat Ini */}
                                <div className="flex items-center justify-between gap-3 text-sm">
                                    <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                                        Kelas Saat Ini
                                    </span>
                                    <span className="inline-flex items-center gap-1 rounded-md bg-sky-100 px-2.5 py-0.5 text-xs font-extrabold text-sky-800 border border-sky-200/60">
                                        {kelas || '-'}
                                    </span>
                                </div>

                                {/* NISN (bila tersedia) */}
                                {nisn && (
                                    <>
                                        <div className="h-px bg-slate-200/70" />
                                        <div className="flex items-center justify-between gap-3 text-sm">
                                            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                                                NISN
                                            </span>
                                            <span className="font-mono font-medium text-slate-700">
                                                {nisn}
                                            </span>
                                        </div>
                                    </>
                                )}

                                {/* Satuan Pendidikan / Sekolah */}
                                <div className="h-px bg-slate-200/70" />
                                <div className="flex items-center justify-between gap-3 text-sm">
                                    <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                                        Sekolah
                                    </span>
                                    <span className="font-semibold text-slate-700 text-right text-xs">
                                        {sekolah ?? 'Sekolah Islam Al Akhyar'}
                                    </span>
                                </div>

                                {/* Ruang & Sesi Ujian (bila terjadwal) */}
                                {daftarSemua[0]?.sesi && (
                                    <>
                                        <div className="h-px bg-slate-200/70" />
                                        <div className="flex items-center justify-between gap-3 text-sm">
                                            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                                                Ruang & Sesi
                                            </span>
                                            <span className="font-semibold text-slate-700 text-right text-xs">
                                                {daftarSemua[0].sesi.nama}
                                                {daftarSemua[0].sesi.ruang ? ` · ${daftarSemua[0].sesi.ruang}` : ''}
                                            </span>
                                        </div>
                                    </>
                                )}
                            </div>

                            <div className="flex items-center justify-end pt-1">
                                <Tombol
                                    varian="primary"
                                    ukuran="sm"
                                    onClick={() => setModalProfilMurid(false)}
                                    className="w-full sm:w-auto"
                                >
                                    Tutup
                                </Tombol>
                            </div>
                        </div>
                    </div>
                </div>
            )}
            {/* Modal Penjelasan Syarat Ujian Akhir Semester (Tidak Eligible) */}
            {ujianInfoEligible && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm animate-in fade-in"
                    onClick={() => setUjianInfoEligible(null)}
                >
                    <div
                        className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl border border-slate-100 animate-in zoom-in-95"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="relative bg-gradient-to-br from-rose-700 via-rose-800 to-rose-900 px-5 pt-6 pb-5 text-white">
                            <button
                                type="button"
                                onClick={() => setUjianInfoEligible(null)}
                                className="absolute right-3.5 top-3.5 inline-flex size-8 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20 active:scale-95 transition"
                                aria-label="Tutup dialog"
                            >
                                <X className="size-4" />
                            </button>
                            <div className="flex items-center gap-3">
                                <div className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-white/20 backdrop-blur-md border border-white/20">
                                    <ShieldAlert className="size-6 text-white" />
                                </div>
                                <div className="min-w-0 pr-6">
                                    <span className="inline-block rounded-full bg-white/20 px-2 py-0.5 text-[11px] font-bold text-rose-100 uppercase tracking-wider mb-1">
                                        Status: Tidak Eligible
                                    </span>
                                    <h2 className="text-lg font-bold leading-tight">
                                        Belum Bisa Mengikuti Ujian
                                    </h2>
                                </div>
                            </div>
                        </div>

                        <div className="p-5 sm:p-6 space-y-4">
                            <div className="rounded-xl border border-slate-200/90 bg-slate-50 p-3.5 space-y-1.5">
                                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Ujian Akhir Semester</p>
                                <p className="font-bold text-slate-800 text-sm leading-snug">{ujianInfoEligible.nama}</p>
                                {ujianInfoEligible.mapel && (
                                    <p className="text-xs text-slate-600">Mata Pelajaran: <span className="font-semibold text-slate-700">{ujianInfoEligible.mapel}</span></p>
                                )}
                            </div>

                            <div className="space-y-3 text-sm text-slate-700 leading-relaxed">
                                <p>
                                    Ujian ini merupakan <strong>Ujian Akhir Semester (UAS / PAS / PAT)</strong> yang mewajibkan status kelayakan (eligible) dari segi administrasi atau keuangan sekolah.
                                </p>

                                <div className="rounded-xl border border-amber-200 bg-amber-50/90 p-4 space-y-2 text-xs text-amber-950">
                                    <p className="font-bold text-amber-950 flex items-center gap-1.5 text-sm">
                                        <span>💡</span>
                                        <span>Bagaimana agar eligible?</span>
                                    </p>
                                    <ol className="list-decimal pl-4 space-y-1.5 leading-normal font-medium">
                                        <li>
                                            <strong>Melunasi tunggakan SPP / Iuran Tahunan</strong> sesuai batas minimum syarat eligible sekolah.
                                        </li>
                                        <li>
                                            <strong>Diberikan dispensasi ujian</strong> secara resmi oleh Admin Sekolah atau Kepala Sekolah/Pimpinan.
                                        </li>
                                    </ol>
                                </div>

                                <p className="text-xs text-slate-500">
                                    Catatan: Ujian selain UAS/PAS/PAT (seperti Ulangan Harian, formatif, kuis, dan PTS) tetap dapat kamu ikuti seperti biasa.
                                </p>
                            </div>

                            <div className="flex items-center justify-end pt-2">
                                <Tombol
                                    varian="primary"
                                    ukuran="sm"
                                    onClick={() => setUjianInfoEligible(null)}
                                    className="w-full sm:w-auto"
                                >
                                    Saya Mengerti
                                </Tombol>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal Pengawas: Tutup Aplikasi dengan PIN */}
            {modalPengawasKeluar && (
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
                                <label className="text-xs font-semibold text-slate-700" htmlFor="pin-pengawas-beranda">
                                    PIN Pengawas
                                </label>
                                <input
                                    id="pin-pengawas-beranda"
                                    type="password"
                                    autoFocus
                                    value={pinPengawas}
                                    onChange={(e) => {
                                        setPinPengawas(e.target.value)
                                        setGalatPin(null)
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
                                    setModalPengawasKeluar(false)
                                    setPinPengawas('')
                                    setGalatPin(null)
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
                                {prosesTutupApp ? 'Menutup...' : 'Tutup Aplikasi'}
                            </Tombol>
                        </div>
                    </form>
                </div>
            )}
        </div>
    )
}

function KartuUjian({
    ujian: u,
    sekarang,
    riwayat,
    tertundaLokal,
    arsipLokal,
    onInfoEligible,
}: {
    ujian: UjianRingkas
    sekarang: number
    riwayat: boolean
    tertundaLokal?: OutboxTertunda
    arsipLokal?: ArsipJawaban
    onInfoEligible?: (u: UjianRingkas) => void
}) {
    const [label, nada] = STATUS[u.status]
    const buka = Date.parse(u.dibuka_pada)
    const tutup = Date.parse(u.ditutup_pada) + u.tambahan_waktu_menit * 60_000
    const sedangDibuka = buka <= sekarang && sekarang <= tutup
    const durasi = u.durasi_menit + u.tambahan_waktu_menit
    const tidakEligible = u.eligible === false

    return (
        <div
            className={cn(
                'group rounded-lg border bg-white p-3.5 sm:p-4.5 transition-all duration-200 shadow-sm hover:shadow-md',
                tidakEligible
                    ? 'border-rose-200/90 bg-rose-50/20 hover:border-rose-300'
                    : sedangDibuka && u.status !== 'selesai'
                      ? 'border-primary/40 ring-1 ring-primary/20 bg-gradient-to-br from-white via-white to-sky-50/30'
                      : 'border-slate-200/90 hover:border-slate-300',
            )}
        >
            {/* Top Row: Mapel & Security Badges + Status */}
            <div className="flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    {tidakEligible && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-rose-100 border border-rose-300 px-2 py-0.5 text-xs font-bold text-rose-700">
                            <ShieldAlert className="size-3" />
                            <span>Tidak Eligible</span>
                        </span>
                    )}
                    {sedangDibuka && u.status !== 'selesai' && !tidakEligible && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-green-100 px-1.5 py-0.5 text-xs font-bold text-green-700">
                            <span className="size-1.5 rounded-full bg-green-500" aria-hidden />
                            <span>Berlangsung</span>
                        </span>
                    )}
                    {u.mapel && (
                        <span className="inline-flex items-center rounded-md bg-primary-50 px-2 py-0.5 text-xs font-extrabold uppercase tracking-wide text-primary-700">
                            {u.mapel}
                        </span>
                    )}
                    {u.level_keamanan === 'lockdown' && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-coral-100 px-1.5 py-0.5 text-xs font-bold text-coral-700">
                            <ShieldAlert className="size-3" />
                            <span>Lockdown</span>
                        </span>
                    )}
                    {u.level_keamanan === 'ketat' && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-1.5 py-0.5 text-xs font-bold text-amber-700">
                            <Lock className="size-3" />
                            <span>Ketat</span>
                        </span>
                    )}
                    {tertundaLokal && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 border border-amber-300 px-1.5 py-0.5 text-xs font-bold text-amber-800">
                            <CloudOff className="size-3" />
                            <span>
                                {tertundaLokal.jumlahTertunda > 0
                                    ? `${tertundaLokal.jumlahTertunda} jawaban belum terkirim`
                                    : 'Menunggu pengumpulan'}
                            </span>
                        </span>
                    )}
                </div>

                <Lencana nada={tidakEligible ? 'red' : nada} className="shrink-0 text-xs py-0.5 px-2">
                    {tidakEligible ? 'Terkunci' : label}
                </Lencana>
            </div>

            {/* Exam Title */}
            <h2 className="mt-1.5 text-body sm:text-body-lg font-bold text-ink leading-snug group-hover:text-primary transition-colors line-clamp-2">
                {u.nama}
            </h2>

            {/* Meta Information List */}
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm text-slate-600">
                <span className="inline-flex items-center gap-1">
                    <CalendarClock className="size-3 text-slate-500 shrink-0" />
                    <span>{hariTanggal(u.dibuka_pada)}, {jamMenit(u.dibuka_pada)}–{jamMenit(u.ditutup_pada)} WITA</span>
                </span>
                <span className="inline-flex items-center gap-1">
                    <Clock className="size-3 text-slate-500 shrink-0" />
                    <span>{durasi} Menit</span>
                </span>
                <span className="inline-flex items-center gap-1">
                    <ListChecks className="size-3 text-slate-500 shrink-0" />
                    <span>{u.jumlah_soal} Soal</span>
                </span>
                {u.sesi && (
                    <span className="inline-flex items-center gap-1">
                        <MapPin className="size-3 text-slate-500 shrink-0" />
                        <span>
                            {u.sesi.nama}
                            {u.sesi.ruang ? ` · ${u.sesi.ruang}` : ''}
                        </span>
                    </span>
                )}
            </div>

            {/* Bottom Actions Area */}
            <div className="mt-3 flex items-center justify-between gap-3 border-t border-slate-100 pt-2.5">
                <div className="min-w-0 text-sm">
                    {tidakEligible ? (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-rose-700 text-xs sm:text-sm truncate">
                            <Lock className="size-3.5 shrink-0" aria-hidden />
                            <span>Ujian Terkunci (Read-Only)</span>
                        </span>
                    ) : (
                        !riwayat && u.status !== 'selesai' && (
                            u.status === 'terkunci' ? (
                                <span className="inline-flex items-center gap-1.5 font-semibold text-coral-700">
                                    <Lock className="size-4 shrink-0" aria-hidden />
                                    <span className="truncate">Tunggu pengawas</span>
                                </span>
                            ) : u.status === 'menunggu_sinkron' ? (
                                <span className="inline-flex items-center gap-1.5 font-semibold text-sky-700">
                                    <RefreshCw className="size-4 shrink-0" aria-hidden />
                                    <span className="truncate">Jawaban dikirim…</span>
                                </span>
                            ) : sekarang < buka ? (
                                <span className="inline-flex items-center gap-1.5 text-slate-700 truncate">
                                    <span className="size-1.5 rounded-full bg-amber-500 shrink-0" aria-hidden />
                                    <span>Dibuka <strong className="font-semibold text-primary">{durasiTenang(buka - sekarang)}</strong></span>
                                    <span className="text-slate-600 hidden sm:inline">({jamMenit(u.dibuka_pada)} WITA)</span>
                                </span>
                            ) : sedangDibuka ? (
                                <span className="inline-flex items-center gap-1.5 text-green-700 font-semibold truncate">
                                    <span className="size-1.5 rounded-full bg-green-500 shrink-0" aria-hidden />
                                    <span>Ditutup pukul <strong className="font-bold">{jamMenit(u.ditutup_pada)}</strong></span>
                                    <span className="text-slate-600 font-normal hidden sm:inline">WITA</span>
                                </span>
                            ) : (
                                <span className="text-slate-600">Jadwal telah berakhir</span>
                            )
                        )
                    )}
                    {!tidakEligible && (riwayat || u.status === 'selesai') && (
                        (() => {
                            const jmlServer = u.jumlah_terjawab_server
                            const jmlClient = arsipLokal?.jumlahTerjawab
                            const beda = jmlServer !== undefined && jmlServer !== null && jmlClient !== undefined && jmlServer !== jmlClient
                            const rincian: string[] = []
                            if (jmlServer !== undefined && jmlServer !== null) rincian.push(`Server: ${jmlServer}/${u.jumlah_soal}`)
                            if (jmlClient !== undefined) rincian.push(`Perangkat: ${jmlClient}/${arsipLokal!.totalSoal}`)

                            return (
                                <span className={cn('text-slate-600', beda && 'font-semibold text-amber-800')}>
                                    {rincian.length > 0 ? rincian.join(' · ') : 'Ujian sudah dikumpulkan'}
                                </span>
                            )
                        })()
                    )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                    {u.hasil_tersedia && u.attempt_id && (
                        <Link
                            to="/hasil/$attemptId"
                            params={{ attemptId: u.attempt_id }}
                            className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-amber-100 px-3.5 text-sm font-bold text-amber-900 transition hover:brightness-95 active:scale-95"
                        >
                            <Trophy className="size-4 text-amber-700" />
                            <span>Hasil</span>
                        </Link>
                    )}

                    {u.status === 'selesai' && u.attempt_id && !tertundaLokal && !tidakEligible && (
                        <Link
                            to="/jawaban/$attemptId"
                            params={{ attemptId: u.attempt_id }}
                            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs sm:text-sm font-bold text-slate-700 hover:bg-slate-50 transition active:scale-95"
                        >
                            <FileCheck2 className="size-4 text-primary" />
                            <span>Bukti Jawaban</span>
                        </Link>
                    )}

                    {tidakEligible ? (
                        <button
                            type="button"
                            onClick={() => onInfoEligible?.(u)}
                            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3.5 text-xs sm:text-sm font-bold text-rose-800 hover:bg-rose-100 transition shadow-sm active:scale-95 cursor-pointer"
                            title="Klik untuk melihat syarat eligible ujian ini"
                        >
                            <Info className="size-4 shrink-0 text-rose-700" />
                            <span>Info Syarat Ujian</span>
                        </button>
                    ) : tertundaLokal ? (
                        <Link
                            to="/kerjakan/$attemptId"
                            params={{ attemptId: tertundaLokal.attemptId }}
                            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-amber-600 px-4 text-sm font-bold text-white shadow-sm hover:bg-amber-700 transition active:scale-95"
                        >
                            <span>Kirim Jawaban</span>
                            <ArrowRight className="size-4 opacity-90" />
                        </Link>
                    ) : (
                        !riwayat && u.status !== 'selesai' && (
                            <Link
                                to="/ujian/$ujianId"
                                params={{ ujianId: u.id }}
                                className={cn(
                                    'inline-flex min-h-11 items-center gap-1.5 rounded-lg px-4 text-sm font-bold transition shadow-sm active:scale-95',
                                    sedangDibuka && (u.status === 'belum_mulai' || u.status === 'mengerjakan')
                                        ? 'bg-primary text-white hover:bg-primary-600 shadow-primary/20'
                                        : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
                                )}
                            >
                                <span>
                                    {u.status === 'terkunci' || u.status === 'menunggu_sinkron'
                                        ? 'Lihat status'
                                        : u.status === 'mengerjakan'
                                          ? 'Lanjutkan Ujian'
                                          : sedangDibuka
                                            ? 'Mulai Ujian'
                                            : 'Persiapan Ujian'}
                                </span>
                                <ArrowRight className="size-4 opacity-80" />
                            </Link>
                        )
                    )}
                </div>
            </div>
        </div>
    )
}

function Kerangka() {
    return (
        <div className="space-y-3" aria-hidden>
            {[0, 1].map((i) => (
                <div key={i} className="h-32 animate-pulse motion-reduce:animate-none rounded-lg bg-white border border-slate-100 p-3.5 shadow-sm space-y-2.5">
                    <div className="flex items-center justify-between">
                        <div className="h-4 w-20 rounded bg-slate-200" />
                        <div className="h-4 w-16 rounded-full bg-slate-100" />
                    </div>
                    <div className="h-5 w-3/4 rounded bg-slate-200" />
                    <div className="flex justify-between items-center pt-2 border-t border-slate-100">
                        <div className="h-3 w-28 rounded bg-slate-100" />
                        <div className="h-7 w-20 rounded-lg bg-slate-200" />
                    </div>
                </div>
            ))}
        </div>
    )
}
