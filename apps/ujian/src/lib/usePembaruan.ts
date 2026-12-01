import { cariUnduhan, cekPembaruan, platformRilis, TTL_CEK_PEMBARUAN_MS, type InfoPembaruan } from '@/lib/pembaruan'
import { cekPembaruanPwaSekarang } from '@/lib/pembaruanPwa'
import { queryClient } from '@/lib/queryClient'
import { useOnline } from '@/lib/useOnline'
import { useQuery } from '@tanstack/react-query'

export type HasilCekPembaruan =
    | { status: 'tersedia-native'; info: InfoPembaruan }
    | { status: 'tersedia-pwa' }
    | { status: 'terbaru' }

/** Pembaruan app yang tersedia di GitHub Releases; null = terbaru / belum dicek / offline / gagal cek. */
export function usePembaruan(): InfoPembaruan | null {
    const online = useOnline()
    const { data } = useQuery({
        queryKey: ['pembaruan-app'],
        queryFn: () => cekPembaruan(),
        enabled: online && platformRilis() !== null,
        // App dibiarkan terbuka berjam-jam di lab: cek ulang setelah jeda yang sama dengan cache.
        staleTime: TTL_CEK_PEMBARUAN_MS,
        refetchInterval: TTL_CEK_PEMBARUAN_MS,
        retry: false,
        refetchOnWindowFocus: false,
    })

    return data ?? null
}

/**
 * Memaksa pemeriksaan pembaruan tanpa menunggu cache 1 jam (atau jeda SW PWA).
 * Memperbarui query cache agar SpanduPembaruan dan TautanUnduhApp langsung tersinkron.
 */
export async function periksaPembaruanSekarang(): Promise<HasilCekPembaruan> {
    if (platformRilis() !== null) {
        const info = await cekPembaruan({ paksa: true })
        queryClient.setQueryData(['pembaruan-app'], info)
        return info ? { status: 'tersedia-native', info } : { status: 'terbaru' }
    }

    const [hasilPwa, unduhan] = await Promise.all([
        cekPembaruanPwaSekarang(),
        cariUnduhan({ paksa: true }),
    ])
    queryClient.setQueryData(['unduhan-app'], unduhan)
    return hasilPwa === 'tersedia' ? { status: 'tersedia-pwa' } : { status: 'terbaru' }
}
