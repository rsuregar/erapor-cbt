import { Capacitor } from '@capacitor/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cekPembaruan, pilihPembaruan, pilihUnduhan, type RilisGithub } from './pembaruan'

const rilis = (tag: string, berkas: string[], ekstra: Partial<RilisGithub> = {}): RilisGithub => ({
    tag_name: tag,
    html_url: `https://github.com/x/y/releases/tag/${tag}`,
    draft: false,
    prerelease: false,
    assets: berkas.map((name) => ({ name, browser_download_url: `https://dl/${tag}/${name}` })),
    ...ekstra,
})

describe('pilihPembaruan', () => {
    it('membandingkan nomor versi, bukan urutan daftar atau tanggal (1.10.0 > 1.9.0)', () => {
        const hasil = pilihPembaruan(
            [rilis('release-desktop-1.10.0', ['a.dmg']), rilis('release-desktop-1.9.0', ['b.dmg'])].reverse(),
            'macos',
            '1.9.0',
        )
        expect(hasil?.versi).toBe('1.10.0')
        expect(hasil?.unduh).toBe('https://dl/release-desktop-1.10.0/a.dmg')
    })

    it('null bila app sudah versi terbaru atau lebih baru', () => {
        const r = [rilis('release-desktop-1.2.0', ['a.dmg'])]
        expect(pilihPembaruan(r, 'macos', '1.2.0')).toBeNull()
        expect(pilihPembaruan(r, 'macos', '1.3.0')).toBeNull()
    })

    it('memisahkan tag per platform: win/macos/android/ios tidak saling terlihat, desktop & mobile berlaku ganda', () => {
        const r = [
            rilis('release-win-2.0.0', ['x.exe']),
            rilis('release-macos-3.0.0', ['x.dmg']),
            rilis('release-android-4.0.0', ['x.apk']),
            rilis('release-ios-5.0.0', ['x.xcarchive.zip']),
            rilis('release-desktop-1.5.0', ['x.exe', 'x.dmg']),
            rilis('release-mobile-1.6.0', ['x.apk', 'x.xcarchive.zip']),
        ]
        expect(pilihPembaruan(r, 'windows', '1.0.0')?.tag).toBe('release-win-2.0.0')
        expect(pilihPembaruan(r, 'macos', '1.0.0')?.tag).toBe('release-macos-3.0.0')
        expect(pilihPembaruan(r, 'android', '1.0.0')?.tag).toBe('release-android-4.0.0')
        expect(pilihPembaruan(r, 'ios', '1.0.0')?.tag).toBe('release-ios-5.0.0')
        // Tag spesifik platform lain tidak mencemari: win hanya melihat desktop & win.
        expect(pilihPembaruan(r.filter((x) => x.tag_name !== 'release-win-2.0.0'), 'windows', '1.0.0')?.tag).toBe('release-desktop-1.5.0')
        expect(pilihPembaruan(r.filter((x) => x.tag_name !== 'release-android-4.0.0'), 'android', '1.0.0')?.tag).toBe('release-mobile-1.6.0')
    })

    it('melewati rilis tanpa berkas platform (build platform itu gagal)', () => {
        const r = [rilis('release-desktop-2.0.0', ['x.exe']), rilis('release-desktop-1.1.0', ['x.dmg'])]
        expect(pilihPembaruan(r, 'macos', '1.0.0')?.versi).toBe('1.1.0')
        expect(pilihPembaruan(r, 'macos', '1.1.0')).toBeNull()
    })

    it('melewati draft, pra-rilis, dan tag di luar skema rilis', () => {
        const r = [
            rilis('release-desktop-9.0.0', ['x.dmg'], { draft: true }),
            rilis('release-desktop-8.0.0-staging', ['x.dmg'], { prerelease: true }),
            rilis('beta-7.0.0', ['x.dmg']),
            rilis('7.0.0', ['x.dmg']),
            rilis('macos-6.0.0', ['x.dmg']),
        ]
        expect(pilihPembaruan(r, 'macos', '1.0.0')).toBeNull()
    })

    it('mengenali tag gabungan vX.Y.Z untuk Windows, macOS (prioritas arm64), dan Android beserta manifes', () => {
        const aset0101 = [
            'cbt-al-akhyar-android-v0.10.1-b8-release.apk',
            'cbt-al-akhyar-macos-v0.10.1-b8-x64.dmg',
            'cbt-al-akhyar-macos-v0.10.1-b8-arm64.dmg',
            'cbt-al-akhyar-macos-v0.10.1-b8-updater.json',
            'cbt-al-akhyar-windows-v0.10.1-b8-x64-setup.exe',
            'cbt-al-akhyar-windows-v0.10.1-b8-updater.json',
        ]
        const aset090 = [
            'cbt-al-akhyar-android-v0.9.0-b6-release.apk',
            'cbt-al-akhyar-macos-v0.9.0-b6-arm64.dmg',
            'cbt-al-akhyar-windows-v0.9.0-b6-x64-setup.exe',
        ]
        const daftar = [rilis('v0.9.0', aset090), rilis('v0.10.1', aset0101), rilis('v0.10.0', aset090)]

        const win = pilihPembaruan(daftar, 'windows', '0.9.0')
        expect(win?.versi).toBe('0.10.1')
        expect(win?.tag).toBe('v0.10.1')
        expect(win?.manifes).toBe('https://dl/v0.10.1/cbt-al-akhyar-windows-v0.10.1-b8-updater.json')

        const mac = pilihPembaruan(daftar, 'macos', '0.9.0')
        expect(mac?.versi).toBe('0.10.1')
        expect(mac?.unduh).toBe('https://dl/v0.10.1/cbt-al-akhyar-macos-v0.10.1-b8-arm64.dmg')
        expect(mac?.manifes).toBe('https://dl/v0.10.1/cbt-al-akhyar-macos-v0.10.1-b8-updater.json')

        const android = pilihPembaruan(daftar, 'android', '0.7.0')
        expect(android?.versi).toBe('0.10.1')
        expect(android?.unduh).toBe('https://dl/v0.10.1/cbt-al-akhyar-android-v0.10.1-b8-release.apk')
    })

    it('mengenali tag release-all-X.Y.Z, release-universal-X.Y.Z, dan release-X.Y.Z', () => {
        expect(pilihPembaruan([rilis('release-all-1.2.0', ['a.apk'])], 'android', '1.0.0')?.versi).toBe('1.2.0')
        expect(pilihPembaruan([rilis('release-universal-1.2.0', ['a.exe'])], 'windows', '1.0.0')?.versi).toBe('1.2.0')
        expect(pilihPembaruan([rilis('release-1.2.0', ['a.dmg'])], 'macos', '1.0.0')?.versi).toBe('1.2.0')
    })

    it('Windows memilih .msi (WiX) dulu, .exe bila msi tidak ada', () => {
        expect(pilihPembaruan([rilis('release-win-1.1.0', ['x.exe', 'x.msi'])], 'windows', '1.0.0')?.unduh).toMatch(/x\.msi$/)
        expect(pilihPembaruan([rilis('release-win-1.1.0', ['x.exe'])], 'windows', '1.0.0')?.unduh).toMatch(/x\.exe$/)
    })

    it('tag "release-win-2" dinormalkan menjadi 2.0.0', () => {
        expect(pilihPembaruan([rilis('release-win-2', ['x.exe'])], 'windows', '1.9.9')?.versi).toBe('2.0.0')
    })

    describe('saluran staging', () => {
        const st = { staging: true, buildApp: 10 }

        it('hanya membaca tag staging-X.Y.Z-bN; app produksi mengabaikannya', () => {
            const r = [
                rilis('staging-0.3.0-b12', ['cbt-staging.apk'], { prerelease: true }),
                rilis('release-android-0.4.0', ['prod.apk']),
            ]
            expect(pilihPembaruan(r, 'android', '0.3.0', st)?.tag).toBe('staging-0.3.0-b12')
            expect(pilihPembaruan(r, 'android', '0.3.0')?.tag).toBe('release-android-0.4.0')
        })

        it('membandingkan versi lalu nomor build', () => {
            const r = [
                rilis('staging-0.3.0-b12', ['a.apk'], { prerelease: true }),
                rilis('staging-0.3.0-b9', ['b.apk'], { prerelease: true }),
                rilis('staging-0.2.9-b40', ['c.apk'], { prerelease: true }),
            ]
            expect(pilihPembaruan(r, 'android', '0.3.0', st)?.versi).toBe('0.3.0-b12')
            expect(pilihPembaruan(r, 'android', '0.3.0', { staging: true, buildApp: 12 })).toBeNull()
            expect(pilihPembaruan(r, 'android', '0.2.9', { staging: true, buildApp: 99 })?.tag).toBe('staging-0.3.0-b12')
        })

        it('melewati build staging tanpa berkas platform ini', () => {
            const r = [rilis('staging-0.3.0-b20', ['x.exe'], { prerelease: true }), rilis('staging-0.3.0-b15', ['x.dmg'], { prerelease: true })]
            expect(pilihPembaruan(r, 'macos', '0.3.0', st)?.tag).toBe('staging-0.3.0-b15')
            expect(pilihPembaruan(r, 'windows', '0.3.0', st)?.tag).toBe('staging-0.3.0-b20')
        })
    })

    describe('manifes updater desktop', () => {
        const berkas = [
            'cbt-al-akhyar-windows-v1.1.0-b5-x64-setup.exe',
            'cbt-al-akhyar-windows-v1.1.0-b5-updater.json',
            'cbt-al-akhyar-macos-v1.1.0-b5-arm64.dmg',
            'cbt-al-akhyar-macos-v1.1.0-b5-updater.json',
        ]

        it('memilih manifes milik platform sendiri', () => {
            const r = [rilis('release-desktop-1.1.0', berkas)]
            expect(pilihPembaruan(r, 'windows', '1.0.0')?.manifes).toBe('https://dl/release-desktop-1.1.0/cbt-al-akhyar-windows-v1.1.0-b5-updater.json')
            expect(pilihPembaruan(r, 'macos', '1.0.0')?.manifes).toBe('https://dl/release-desktop-1.1.0/cbt-al-akhyar-macos-v1.1.0-b5-updater.json')
        })

        it('tanpa manifes (build tanpa kunci updater) tetap menawarkan unduh manual', () => {
            const hasil = pilihPembaruan([rilis('release-desktop-1.1.0', ['x.exe'])], 'windows', '1.0.0')
            expect(hasil?.unduh).toBe('https://dl/release-desktop-1.1.0/x.exe')
            expect(hasil).not.toHaveProperty('manifes')
        })

        it('saluran staging juga membawa manifes', () => {
            const r = [rilis('staging-1.1.0-b7', berkas, { prerelease: true })]
            expect(pilihPembaruan(r, 'macos', '1.1.0', { staging: true, buildApp: 6 })?.manifes).toMatch(/macos.*-updater\.json$/)
        })

        it('macOS memisahkan unduhan dan manifes updater antara Intel (x64) dan Apple Silicon (arm64)', () => {
            const berkasMulti = [
                'cbt-al-akhyar-macos-v1.2.0-b9-arm64.dmg',
                'cbt-al-akhyar-macos-v1.2.0-b9-arm64-updater.json',
                'cbt-al-akhyar-macos-v1.2.0-b9-x64.dmg',
                'cbt-al-akhyar-macos-v1.2.0-b9-x64-updater.json',
            ]
            const r = [rilis('release-desktop-1.2.0', berkasMulti)]
            const intel = pilihPembaruan(r, 'macos', '1.1.0', { staging: false, buildApp: 0, arch: 'x64' })
            expect(intel?.unduh).toBe('https://dl/release-desktop-1.2.0/cbt-al-akhyar-macos-v1.2.0-b9-x64.dmg')
            expect(intel?.manifes).toBe('https://dl/release-desktop-1.2.0/cbt-al-akhyar-macos-v1.2.0-b9-x64-updater.json')

            const arm = pilihPembaruan(r, 'macos', '1.1.0', { staging: false, buildApp: 0, arch: 'arm64' })
            expect(arm?.unduh).toBe('https://dl/release-desktop-1.2.0/cbt-al-akhyar-macos-v1.2.0-b9-arm64.dmg')
            expect(arm?.manifes).toBe('https://dl/release-desktop-1.2.0/cbt-al-akhyar-macos-v1.2.0-b9-arm64-updater.json')
        })

        it('macOS tetap fallback ke manifes legacy tanpa sufiks arch untuk rilis lama dan menolak DMG arsitektur lain', () => {
            const r = [
                rilis('release-desktop-1.1.0', [
                    'cbt-al-akhyar-macos-v1.1.0-b5-arm64.dmg',
                    'cbt-al-akhyar-macos-v1.1.0-b5-x64.dmg',
                    'cbt-al-akhyar-macos-v1.1.0-b5-updater.json',
                ]),
            ]
            expect(pilihPembaruan(r, 'macos', '1.0.0', { staging: false, buildApp: 0, arch: 'arm64' })?.manifes).toBe(
                'https://dl/release-desktop-1.1.0/cbt-al-akhyar-macos-v1.1.0-b5-updater.json',
            )
            expect(pilihPembaruan(r, 'macos', '1.0.0', { staging: false, buildApp: 0, arch: 'x64' })?.manifes).toBe(
                'https://dl/release-desktop-1.1.0/cbt-al-akhyar-macos-v1.1.0-b5-updater.json',
            )

            const hanyaArm = [rilis('release-desktop-1.2.0', ['cbt-al-akhyar-macos-v1.2.0-b6-arm64.dmg'])]
            expect(pilihPembaruan(hanyaArm, 'macos', '1.0.0', { staging: false, buildApp: 0, arch: 'x64' })).toBeNull()
        })
    })
})

describe('pilihUnduhan', () => {
    it('ambil rilis terbaru tiap platform (Windows .msi, macOS .dmg, Android .apk), lewati pra-rilis', () => {
        const hasil = pilihUnduhan([
            rilis('release-desktop-0.5.0', ['cbt-windows-x64-setup.exe', 'cbt-windows-x64.msi', 'cbt-macos-arm64.dmg']),
            rilis('release-desktop-0.4.0', ['old.exe', 'old.dmg']),
            rilis('release-android-0.5.0', ['cbt.apk']),
            rilis('release-android-0.6.0', ['beta.apk'], { prerelease: true }),
            rilis('staging-0.7.0-b3', ['s.apk'], { prerelease: true }),
        ])
        expect(hasil.windows?.unduh).toBe('https://dl/release-desktop-0.5.0/cbt-windows-x64.msi')
        expect(hasil.macos?.versi).toBe('0.5.0')
        expect(hasil.android?.unduh).toBe('https://dl/release-android-0.5.0/cbt.apk')
    })

    it('platform tanpa berkas tidak diisi', () => {
        expect(pilihUnduhan([rilis('release-android-1.0.0', ['a.apk'])])).toEqual({
            android: expect.objectContaining({ versi: '1.0.0' }),
        })
    })

    it('saluran staging memakai tag staging terbaru', () => {
        const hasil = pilihUnduhan([rilis('staging-0.4.0-b2', ['s.apk'], { prerelease: true }), rilis('release-android-0.5.0', ['a.apk'])], { staging: true, buildApp: 0 })
        expect(hasil.android?.versi).toBe('0.4.0-b2')
    })

    it('memilih versi tertinggi untuk tag vX.Y.Z termasuk macos (arm64) dan macos_intel (x64) meski urutan terbalik', () => {
        const hasil = pilihUnduhan([
            rilis('v0.9.0', [
                'cbt-al-akhyar-windows-v0.9.0-b6-x64-setup.exe',
                'cbt-al-akhyar-macos-v0.9.0-b6-arm64.dmg',
                'cbt-al-akhyar-macos-v0.9.0-b6-x64.dmg',
                'cbt-al-akhyar-android-v0.9.0-b6-release.apk',
            ]),
            rilis('v0.10.1', [
                'cbt-al-akhyar-windows-v0.10.1-b8-x64-setup.exe',
                'cbt-al-akhyar-macos-v0.10.1-b8-x64.dmg',
                'cbt-al-akhyar-macos-v0.10.1-b8-arm64.dmg',
                'cbt-al-akhyar-android-v0.10.1-b8-release.apk',
            ]),
        ])
        expect(hasil.windows?.versi).toBe('0.10.1')
        expect(hasil.macos?.versi).toBe('0.10.1')
        expect(hasil.macos?.unduh).toBe('https://dl/v0.10.1/cbt-al-akhyar-macos-v0.10.1-b8-arm64.dmg')
        expect(hasil.macos_intel?.versi).toBe('0.10.1')
        expect(hasil.macos_intel?.unduh).toBe('https://dl/v0.10.1/cbt-al-akhyar-macos-v0.10.1-b8-x64.dmg')
        expect(hasil.android?.versi).toBe('0.10.1')
    })
})

describe('cekPembaruan ({ paksa })', () => {
    afterEach(() => {
        vi.restoreAllMocks()
        vi.unstubAllGlobals()
    })

    it('memakai cache saat cek biasa, dan melewati cache + cache HTTP saat paksa: true', async () => {
        vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('android')
        const store = new Map<string, string>([
            [
                'cbt:cek-pembaruan',
                JSON.stringify({ pada: Date.now(), versiApp: __VERSI_APP__, info: null }),
            ],
        ])
        vi.stubGlobal('localStorage', {
            getItem: (k: string) => store.get(k) ?? null,
            setItem: (k: string, v: string) => {
                store.set(k, v)
            },
        })
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => [rilis('v99.0.0', ['cbt-al-akhyar-android-v99.0.0-release.apk'])],
        })
        vi.stubGlobal('fetch', fetchMock)

        // Cek biasa masih membaca cache null tanpa memanggil jaringan
        await expect(cekPembaruan()).resolves.toBeNull()
        expect(fetchMock).not.toHaveBeenCalled()

        // Cek paksa melewati localStorage + HTTP cache dan langsung menemukan v99.0.0
        const hasil = await cekPembaruan({ paksa: true })
        expect(hasil?.versi).toBe('99.0.0')
        expect(fetchMock).toHaveBeenCalledTimes(1)
        expect(fetchMock.mock.calls[0]?.[1]).toEqual(
            expect.objectContaining({ cache: 'no-store' }),
        )
        // Cache lokal ikut diperbarui agar panggilan berikutnya konsisten
        await expect(cekPembaruan()).resolves.toEqual(expect.objectContaining({ versi: '99.0.0' }))
        expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('memberi pesan jelas bila batas API GitHub (403/429) tercapai', async () => {
        vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('android')
        vi.stubGlobal('localStorage', {
            getItem: () => null,
            setItem: () => undefined,
        })
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue({
                ok: false,
                status: 403,
            }),
        )

        await expect(cekPembaruan({ paksa: true })).rejects.toThrow(/Batas cek pembaruan/i)
    })
})
