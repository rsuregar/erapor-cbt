import { describe, expect, it } from 'vitest'
import {
    evaluasiKepergianSingkat,
    harusCatatKeluarLayarPenuh,
    harusCatatLayarDibagi,
    harusCatatMuatUlang,
    harusKonfirmasiBlur,
    harusPantauBlurWindow,
    harusPantauLayarDibagi,
    klasifikasiKepergian,
    TOLERANSI_PERGI_DESKTOP_MS,
    TOLERANSI_PERGI_MS,
    toleransiKepergianMs,
} from './deteksiKepergian'

describe('deteksiKepergian', () => {
    it('mengaktifkan pantauan window.blur pada semua platform non-native non-Tauri (desktop, iOS, dan Android PWA)', () => {
        expect(harusPantauBlurWindow({ adaNative: true, jenisPerangkat: 'android' })).toBe(false)
        expect(harusPantauBlurWindow({ adaNative: false, jenisPerangkat: 'android' })).toBe(true)
        expect(harusPantauBlurWindow({ adaNative: false, jenisPerangkat: 'ios' })).toBe(true)
        expect(harusPantauBlurWindow({ adaNative: true, jenisPerangkat: 'ios' })).toBe(false)
        expect(harusPantauBlurWindow({ adaNative: false, isTauri: true, jenisPerangkat: 'desktop' })).toBe(false)
        expect(harusPantauBlurWindow({ adaNative: false, isTauri: false, jenisPerangkat: 'desktop' })).toBe(true)
        expect(harusPantauBlurWindow({ adaNative: false, jenisPerangkat: 'desktop' })).toBe(true)
    })

    it('memerlukan konfirmasi blur singkat di iOS/iPadOS dan Android PWA, serta memantau layar dibagi untuk HP/tablet non-Tauri', () => {
        expect(harusKonfirmasiBlur('ios')).toBe(true)
        expect(harusKonfirmasiBlur('android')).toBe(true)
        expect(harusKonfirmasiBlur('desktop')).toBe(false)

        expect(harusPantauLayarDibagi({ isTauri: false, jenisPerangkat: 'ios' })).toBe(true)
        expect(harusPantauLayarDibagi({ isTauri: false, jenisPerangkat: 'android' })).toBe(true)
        expect(harusPantauLayarDibagi({ isTauri: false, jenisPerangkat: 'desktop' })).toBe(false)
        expect(harusPantauLayarDibagi({ isTauri: true, jenisPerangkat: 'ios' })).toBe(false)

        expect(harusCatatLayarDibagi({ layarDibagiAktif: true, terlihat: true })).toBe(true)
        expect(harusCatatLayarDibagi({ layarDibagiAktif: true, terlihat: false })).toBe(false)
        expect(harusCatatLayarDibagi({ layarDibagiAktif: false, terlihat: true })).toBe(false)
    })

    it('mengabaikan kepergian sangat singkat di bawah MIN_PERGI_MS', () => {
        expect(
            klasifikasiKepergian({
                platform: 'pwa',
                layarMatiNative: false,
                selisihDindingMs: 500,
                selisihMonotonikMs: 500,
            }),
        ).toBeNull()
    })

    it('mengklasifikasikan layar mati dari Android native sebagai layar_mati', () => {
        expect(
            klasifikasiKepergian({
                platform: 'android',
                layarMatiNative: true,
                selisihDindingMs: 4200,
                selisihMonotonikMs: 4200,
            }),
        ).toEqual({ jenis: 'layar_mati', durasiMs: 4200 })
    })

    it('mengklasifikasikan perangkat sleep/suspend di desktop sebagai layar_mati, namun tidak salah melabeli pembekuan WebKit iOS atau tab Android sebagai layar_mati', () => {
        expect(
            klasifikasiKepergian({
                platform: 'pwa',
                jenisPerangkat: 'desktop',
                layarMatiNative: false,
                selisihDindingMs: 25_000,
                selisihMonotonikMs: 1200,
            }),
        ).toEqual({ jenis: 'layar_mati', durasiMs: 25_000 })

        expect(
            klasifikasiKepergian({
                platform: 'pwa',
                jenisPerangkat: 'ios',
                layarMatiNative: false,
                selisihDindingMs: 8000,
                selisihMonotonikMs: 150,
            }),
        ).toEqual({ jenis: 'pindah_tab', durasiMs: 8000 })

        expect(
            klasifikasiKepergian({
                platform: 'pwa',
                jenisPerangkat: 'android',
                layarMatiNative: false,
                selisihDindingMs: 8000,
                selisihMonotonikMs: 150,
            }),
        ).toEqual({ jenis: 'pindah_tab', durasiMs: 8000 })

        expect(
            klasifikasiKepergian({
                platform: 'android',
                jenisPerangkat: 'android',
                layarMatiNative: false,
                selisihDindingMs: 8000,
                selisihMonotonikMs: 150,
            }),
        ).toEqual({ jenis: 'latar_belakang', durasiMs: 8000 })
    })

    it('mentoleransi kepergian singkat di bawah toleransi (1–2.4 detik mobile / < 1.5 detik desktop), kecuali paksaCatatSingkat', () => {
        expect(toleransiKepergianMs({ pakaiTauri: true, jenisPerangkat: 'desktop' })).toBe(TOLERANSI_PERGI_DESKTOP_MS)
        expect(toleransiKepergianMs({ pakaiTauri: false, jenisPerangkat: 'desktop' })).toBe(TOLERANSI_PERGI_DESKTOP_MS)
        expect(toleransiKepergianMs({ pakaiTauri: false, jenisPerangkat: 'ios' })).toBe(TOLERANSI_PERGI_MS)

        expect(
            klasifikasiKepergian({
                platform: 'pwa',
                layarMatiNative: false,
                selisihDindingMs: 1800,
                selisihMonotonikMs: 1700,
            }),
        ).toBeNull()

        expect(
            klasifikasiKepergian({
                platform: 'pwa',
                layarMatiNative: false,
                selisihDindingMs: 1800,
                selisihMonotonikMs: 1700,
                paksaCatatSingkat: true,
            }),
        ).toEqual({ jenis: 'pindah_tab', durasiMs: 1800 })
    })

    it('mengklasifikasikan pindah tab di PWA dan aplikasi ke latar di native saat melewati toleransi (>= 2.5 dtk mobile, >= 1.5 dtk desktop)', () => {
        expect(
            klasifikasiKepergian({
                platform: 'pwa',
                jenisPerangkat: 'desktop',
                layarMatiNative: false,
                selisihDindingMs: 1600,
                selisihMonotonikMs: 1600,
                toleransiPergiMs: TOLERANSI_PERGI_DESKTOP_MS,
            }),
        ).toEqual({ jenis: 'pindah_tab', durasiMs: 1600 })

        expect(
            klasifikasiKepergian({
                platform: 'pwa',
                layarMatiNative: false,
                selisihDindingMs: 3000,
                selisihMonotonikMs: 2900,
            }),
        ).toEqual({ jenis: 'pindah_tab', durasiMs: 3000 })

        expect(
            klasifikasiKepergian({
                platform: 'android',
                layarMatiNative: false,
                selisihDindingMs: 3000,
                selisihMonotonikMs: 2900,
            }),
        ).toEqual({ jenis: 'latar_belakang', durasiMs: 3000 })
    })

    it('evaluasiKepergianSingkat menghitung intip cepat berulang dalam jendela 2 menit dan kedaluwarsa di luar jendela', () => {
        const t0 = 1_000_000
        const ev1 = evaluasiKepergianSingkat([], t0)
        expect(ev1).toEqual({ lewatiBatas: false, riwayatBaru: [t0] })

        const ev2 = evaluasiKepergianSingkat(ev1.riwayatBaru, t0 + 30_000)
        expect(ev2).toEqual({ lewatiBatas: false, riwayatBaru: [t0, t0 + 30_000] })

        // Ke-3 dalam 2 menit -> melewati batas & reset riwayat.
        const ev3 = evaluasiKepergianSingkat(ev2.riwayatBaru, t0 + 60_000)
        expect(ev3).toEqual({ lewatiBatas: true, riwayatBaru: [] })

        // Di luar jendela 2 menit -> entri lama kedaluwarsa.
        const evLuar = evaluasiKepergianSingkat([t0, t0 + 10_000], t0 + 150_000)
        expect(evLuar).toEqual({ lewatiBatas: false, riwayatBaru: [t0 + 150_000] })
    })

    it('harusCatatKeluarLayarPenuh menghindari false positive dan hukuman ganda dengan pindah_tab', () => {
        expect(harusCatatKeluarLayarPenuh({ layarPenuhAktif: true, terlihat: true, sedangPergi: false, punyaFokus: true })).toBe(false)
        expect(harusCatatKeluarLayarPenuh({ layarPenuhAktif: false, terlihat: false, sedangPergi: false, punyaFokus: true })).toBe(false)
        expect(harusCatatKeluarLayarPenuh({ layarPenuhAktif: false, terlihat: true, sedangPergi: true, punyaFokus: true })).toBe(false)
        expect(harusCatatKeluarLayarPenuh({ layarPenuhAktif: false, terlihat: true, sedangPergi: false, punyaFokus: false })).toBe(false)
        expect(harusCatatKeluarLayarPenuh({ layarPenuhAktif: false, terlihat: true, sedangPergi: false, punyaFokus: true })).toBe(true)
    })

    it('harusCatatMuatUlang mengabaikan reload internal pembersihan SW dan pembukaan pertama', () => {
        expect(harusCatatMuatUlang({ pernahDibukaDiTab: false, reloadInternal: false })).toBe(false)
        expect(harusCatatMuatUlang({ pernahDibukaDiTab: true, reloadInternal: true })).toBe(false)
        expect(harusCatatMuatUlang({ pernahDibukaDiTab: true, reloadInternal: false })).toBe(true)
    })
})
