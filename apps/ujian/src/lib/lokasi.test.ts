import { afterEach, describe, expect, it, vi } from 'vitest'
import { ambilPosisi, kodeGalatLokasi, petunjukIzin } from './lokasi'

const asliGeo = Object.getOwnPropertyDescriptor(navigator, 'geolocation')
const asliUa = Object.getOwnPropertyDescriptor(navigator, 'userAgent')
const asliWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')

function aturGeo(getCurrentPosition: Geolocation['getCurrentPosition']) {
    Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: { getCurrentPosition } as unknown as Geolocation,
    })
}

function aturUa(ua: string) {
    Object.defineProperty(navigator, 'userAgent', {
        configurable: true,
        value: ua,
    })
}

afterEach(() => {
    if (asliGeo) Object.defineProperty(navigator, 'geolocation', asliGeo)
    else delete (navigator as unknown as { geolocation?: unknown }).geolocation
    if (asliUa) Object.defineProperty(navigator, 'userAgent', asliUa)
    if (asliWindow) Object.defineProperty(globalThis, 'window', asliWindow)
    else delete (globalThis as unknown as { window?: unknown }).window
})

describe('lokasi — fallback laptop & petunjuk desktop', () => {
    it('mencoba ulang dengan enableHighAccuracy=false bila percobaan GPS akurasi tinggi gagal/timeout', async () => {
        const panggilan: PositionOptions[] = []
        aturGeo((sukses, gagal, opsi) => {
            panggilan.push(opsi ?? {})
            if (panggilan.length === 1) {
                gagal?.({
                    code: 3,
                    PERMISSION_DENIED: 1,
                    POSITION_UNAVAILABLE: 2,
                    TIMEOUT: 3,
                    message: 'timeout',
                } as GeolocationPositionError)
                return
            }
            sukses({
                coords: { latitude: -5.15, longitude: 119.43, accuracy: 35 } as GeolocationCoordinates,
                timestamp: Date.now(),
            } as GeolocationPosition)
        })

        const pos = await ambilPosisi({ batasMs: 15_000 })
        expect(panggilan).toHaveLength(2)
        expect(panggilan[0].enableHighAccuracy).toBe(true)
        expect(panggilan[1].enableHighAccuracy).toBe(false)
        expect(pos.lat).toBe(-5.15)
        expect(pos.akurasi_m).toBe(35)
    })

    it('tidak mencoba ulang bila izin langsung ditolak (PERMISSION_DENIED)', async () => {
        const mock = vi.fn<Geolocation['getCurrentPosition']>((_, gagal) => {
            gagal?.({
                code: 1,
                PERMISSION_DENIED: 1,
                POSITION_UNAVAILABLE: 2,
                TIMEOUT: 3,
                message: 'denied',
            } as GeolocationPositionError)
        })
        aturGeo(mock)

        await expect(ambilPosisi()).rejects.toSatisfy((e: unknown) => kodeGalatLokasi(e) === 'DITOLAK')
        expect(mock).toHaveBeenCalledTimes(1)
    })

    it('menampilkan petunjuk Pengaturan OS (bukan gembok alamat browser) saat berjalan di Tauri desktop', () => {
        Object.defineProperty(globalThis, 'window', {
            configurable: true,
            value: { __TAURI_INTERNALS__: {} },
        })
        aturUa('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36')
        expect(petunjukIzin()).toContain('Pengaturan Windows')
        expect(petunjukIzin()).not.toContain('ikon gembok')

        aturUa('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15')
        expect(petunjukIzin()).toContain('Pengaturan Sistem')
        expect(petunjukIzin()).not.toContain('ikon gembok')
    })
})
