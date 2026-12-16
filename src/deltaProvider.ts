import type { BarRange, DataProvider, ProviderInfo, SymbolDescriptor, SymbolInfo } from '@luxalgo/vela';

/** One bar in Vela's neutral shape (open time in epoch ms). */
interface Bar {
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume?: number;
}

type Json = Record<string, unknown>;

/** Delta Exchange India perpetual from `/v2/products`. */
export interface DeltaMarket {
    symbol: string;
    description?: string;
    baseAsset?: string;
    quoteAsset?: string;
    tickSize?: number;
}

/** Vela canonical timeframe → Delta `resolution`. */
const TF_TO_RES: Record<string, string> = {
    '1': '1m',
    '3': '3m',
    '5': '5m',
    '15': '15m',
    '30': '30m',
    '60': '1h',
    '120': '2h',
    '240': '4h',
    '360': '6h',
    D: '1d',
    '1D': '1d',
    W: '1w',
    '1W': '1w',
};
const SUPPORTED_TIMEFRAMES = ['1', '3', '5', '15', '30', '60', '120', '240', '360', 'D', 'W'];
const RES_SEC: Record<string, number> = {
    '1m': 60,
    '3m': 180,
    '5m': 300,
    '15m': 900,
    '30m': 1800,
    '1h': 3600,
    '2h': 7200,
    '4h': 14400,
    '6h': 21600,
    '1d': 86400,
    '1w': 604800,
};

/** Delta returns at most 2000 candles per request. */
const PAGE_LIMIT = 2000;
const DEFAULT_BARS = 1000;
const MAX_PAGES = 10;

const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v));

export function parseProducts(body: unknown): DeltaMarket[] {
    const list = (body as Json)?.result;
    if (!Array.isArray(list)) return [];
    const out: DeltaMarket[] = [];
    for (const raw of list) {
        const p = raw as Json;
        if (!p || p.contract_type !== 'perpetual_futures' || (p.state && p.state !== 'live')) continue;
        const symbol = String(p.symbol ?? '');
        if (!symbol) continue;
        out.push({
            symbol,
            description: p.description != null ? String(p.description) : undefined,
            baseAsset: (p.underlying_asset as Json | undefined)?.symbol as string | undefined,
            quoteAsset: (p.quoting_asset as Json | undefined)?.symbol as string | undefined,
            tickSize: p.tick_size != null ? num(p.tick_size) : undefined,
        });
    }
    return out;
}

export function parseCandles(body: unknown): Bar[] {
    const list = (body as Json)?.result;
    if (!Array.isArray(list)) return [];
    const bars: Bar[] = [];
    for (const raw of list) {
        const k = raw as Json;
        const bar = {
            time: num(k.time) * 1000,
            open: num(k.open),
            high: num(k.high),
            low: num(k.low),
            close: num(k.close),
            volume: num(k.volume ?? 0),
        };
        if (!Number.isFinite(bar.time) || !Number.isFinite(bar.close)) continue;
        if (!Number.isFinite(bar.volume)) bar.volume = 0;
        bars.push(bar);
    }
    return bars;
}

function dedupeSorted(bars: Bar[]): Bar[] {
    const byTime = new Map<number, Bar>();
    for (const b of bars) byTime.set(b.time, b);
    return [...byTime.values()].sort((a, b) => a.time - b.time);
}

/**
 * Vela data provider for Delta Exchange India perpetual futures:
 * - markets from `GET {base}/v2/products?contract_types=perpetual_futures`
 * - candles from `GET {base}/v2/history/candles?resolution&symbol&start&end` (seconds)
 *
 * `baseUrl` is the ChartBE proxy's `/delta` prefix (or Delta's API host directly).
 */
export class DeltaProvider implements DataProvider {
    private marketsPromise: Promise<DeltaMarket[]> | null = null;

    constructor(private readonly baseUrl: string) {}

    info(): ProviderInfo {
        return {
            name: 'delta',
            displayName: 'Delta Exchange India',
            requiresApiKey: false,
            supportedTimeframes: SUPPORTED_TIMEFRAMES,
            capabilities: { enumerate: true, stream: false, symbolInfo: true },
        };
    }

    /** Fetch (once) and cache the perpetual market list. Rejects if the API is unreachable. */
    markets(): Promise<DeltaMarket[]> {
        if (!this.marketsPromise) {
            this.marketsPromise = this.get('/v2/products?contract_types=perpetual_futures')
                .then((body) => {
                    const markets = parseProducts(body);
                    if (!markets.length) throw new Error('products returned no perpetual markets');
                    return markets;
                })
                .catch((e) => {
                    this.marketsPromise = null;
                    throw e;
                });
        }
        return this.marketsPromise;
    }

    async listSymbols(): Promise<SymbolDescriptor[]> {
        try {
            return (await this.markets()).map((m) => ({
                ticker: m.symbol,
                description: m.baseAsset && m.quoteAsset ? `${m.baseAsset} / ${m.quoteAsset} Perpetual` : `${m.symbol} Perpetual`,
                type: 'crypto',
            }));
        } catch (e) {
            console.warn(`[delta] could not load the market list: ${errText(e)}`);
            return [];
        }
    }

    async getSymbolInfo(ticker: string): Promise<SymbolInfo | undefined> {
        const m = (await this.markets().catch(() => [] as DeltaMarket[])).find((x) => x.symbol === ticker.toUpperCase());
        return {
            ticker: ticker.toUpperCase(),
            description: m?.baseAsset && m.quoteAsset ? `${m.baseAsset} / ${m.quoteAsset} Perpetual` : undefined,
            type: 'crypto',
            timezone: 'Etc/UTC',
            session: '24x7',
            currency: m?.quoteAsset,
            ...(m?.tickSize ? { mintick: m.tickSize } : {}),
        } as SymbolInfo;
    }

    async getBars(ticker: string, timeframe: string, range: BarRange): Promise<Bar[]> {
        const resolution = TF_TO_RES[timeframe] ?? TF_TO_RES[timeframe.toUpperCase()];
        if (!resolution) {
            console.warn(`[delta] timeframe "${timeframe}" is not supported`);
            return [];
        }
        const symbol = ticker.toUpperCase();
        const step = RES_SEC[resolution]!;
        let end = Math.floor((range.to ?? Date.now()) / 1000);
        const fromSec = range.from != null ? Math.floor(range.from / 1000) : null;
        const wanted = range.limit ?? (fromSec != null ? Math.ceil((end - fromSec) / step) + 1 : DEFAULT_BARS);
        const out: Bar[] = [];

        try {
            // Page backwards from `end` until we have enough bars or reach `from`.
            for (let page = 0; page < MAX_PAGES; page++) {
                const count = Math.min(PAGE_LIMIT, Math.max(1, wanted - out.length));
                let start = end - count * step;
                if (fromSec != null) start = Math.max(start, fromSec - step);
                const q = new URLSearchParams({ resolution, symbol, start: String(start), end: String(end) });
                const bars = parseCandles(await this.get(`/v2/history/candles?${q}`));
                if (!bars.length) break;
                out.push(...bars);
                if (out.length >= wanted || (fromSec != null && start <= fromSec)) break;
                end = start - 1;
            }
        } catch (e) {
            console.warn(`[delta] failed to fetch ${symbol} ${resolution}: ${errText(e)}`);
        }

        let bars = dedupeSorted(out);
        if (range.from != null) bars = bars.filter((b) => b.time >= range.from! - step * 1000);
        if (range.limit != null && bars.length > range.limit) bars = bars.slice(-range.limit);
        return bars;
    }

    private async get(path: string): Promise<unknown> {
        const res = await fetch(this.baseUrl.replace(/\/$/, '') + path, { headers: { accept: 'application/json' } });
        if (!res.ok) throw new Error(`HTTP ${res.status} on ${path}`);
        return res.json();
    }
}

function errText(e: unknown): string {
    return e instanceof Error ? e.message : String(e);
}
