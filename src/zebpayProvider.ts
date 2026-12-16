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

/** ZebPay futures market from `/exchange/exchangeInfo` (fields read defensively). */
interface ZebpayMarket {
    symbol: string;
    baseAsset?: string;
    quoteAsset?: string;
    status?: string;
    tickSz?: number;
    pricePrecision?: number;
}

export const ZEBPAY_DEFAULT_BASE_URL = 'https://futuresbe.zebpay.com';

/** Vela canonical timeframe → ZebPay interval string. */
const TF_TO_INTERVAL: Record<string, string> = {
    '1': '1m',
    '5': '5m',
    '15': '15m',
    '30': '30m',
    '60': '1h',
    '120': '2h',
    '240': '4h',
    '720': '12h',
    D: '1d',
    '1D': '1d',
    W: '1w',
    '1W': '1w',
};
const SUPPORTED_TIMEFRAMES = ['1', '5', '15', '30', '60', '120', '240', '720', 'D', 'W'];
const TF_MS: Record<string, number> = {
    '1m': 60_000,
    '5m': 300_000,
    '15m': 900_000,
    '30m': 1_800_000,
    '1h': 3_600_000,
    '2h': 7_200_000,
    '4h': 14_400_000,
    '12h': 43_200_000,
    '1d': 86_400_000,
    '1w': 604_800_000,
};

/** Page size per klines request (the site itself asks for a few hundred). */
const PAGE_LIMIT = 500;
/** Upper bound on pages per getBars call, so a deep history request can't loop forever. */
const MAX_PAGES = 20;

const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v));

/** Unwrap the common `{ data: … }` / `{ data: { symbols } }` / `{ result: … }` envelopes. */
function unwrap(body: unknown): unknown {
    let cur = body;
    for (let i = 0; i < 3 && cur && typeof cur === 'object' && !Array.isArray(cur); i++) {
        const o = cur as Json;
        const next = o.data ?? o.result ?? o.payload;
        if (next === undefined) break;
        cur = next;
    }
    return cur;
}

/** Parse the exchangeInfo response into markets, accepting the shapes ZebPay is known to use. */
export function parseMarkets(body: unknown): ZebpayMarket[] {
    const inner = unwrap(body);
    let list: unknown[] = [];
    if (Array.isArray(inner)) list = inner;
    else if (inner && typeof inner === 'object') {
        const o = inner as Json;
        const arr = o.symbols ?? o.markets ?? o.pairs ?? o.contracts;
        if (Array.isArray(arr)) list = arr;
    }
    const out: ZebpayMarket[] = [];
    for (const raw of list) {
        if (!raw || typeof raw !== 'object') continue;
        const m = raw as Json;
        const symbol = String(m.symbol ?? m.pair ?? m.name ?? '').toUpperCase();
        if (!symbol) continue;
        out.push({
            symbol,
            baseAsset: m.baseAsset != null ? String(m.baseAsset) : undefined,
            quoteAsset: m.quoteAsset != null ? String(m.quoteAsset) : undefined,
            status: m.status != null ? String(m.status) : undefined,
            tickSz: m.tickSz != null ? num(m.tickSz) : undefined,
            pricePrecision: m.pricePrecision != null ? num(m.pricePrecision) : undefined,
        });
    }
    return out;
}

/** Parse a klines response: rows as `[t, o, h, l, c, v, …]` arrays or as objects. */
export function parseKlines(body: unknown): Bar[] {
    const inner = unwrap(body);
    let rows: unknown[] = [];
    if (Array.isArray(inner)) rows = inner;
    else if (inner && typeof inner === 'object') {
        const o = inner as Json;
        const arr = o.klines ?? o.candles ?? o.list ?? o.data;
        if (Array.isArray(arr)) rows = arr;
    }
    const bars: Bar[] = [];
    for (const r of rows) {
        let bar: Bar | null = null;
        if (Array.isArray(r)) {
            bar = { time: num(r[0]), open: num(r[1]), high: num(r[2]), low: num(r[3]), close: num(r[4]), volume: num(r[5]) };
        } else if (r && typeof r === 'object') {
            const k = r as Json;
            bar = {
                time: num(k.openTime ?? k.time ?? k.t ?? k.timestamp ?? k.startTime),
                open: num(k.open ?? k.o),
                high: num(k.high ?? k.h),
                low: num(k.low ?? k.l),
                close: num(k.close ?? k.c),
                volume: num(k.volume ?? k.v ?? 0),
            };
        }
        if (!bar || !Number.isFinite(bar.time) || !Number.isFinite(bar.close)) continue;
        if (bar.time < 1e12) bar.time *= 1000; // seconds → ms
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
 * Vela data provider for ZebPay futures:
 * - coin list from `GET  {base}/exchange/exchangeInfo`
 * - candles from   `POST {base}/market/klines` with `{ pair, interval, endTime, limit }`
 *
 * `baseUrl` can point at a CORS proxy if the browser is not allowed to call ZebPay directly.
 */
export class ZebpayProvider implements DataProvider {
    private marketsPromise: Promise<ZebpayMarket[]> | null = null;

    constructor(private readonly baseUrl: string = ZEBPAY_DEFAULT_BASE_URL) {}

    info(): ProviderInfo {
        return {
            name: 'zebpay',
            displayName: 'ZebPay Futures',
            requiresApiKey: false,
            supportedTimeframes: SUPPORTED_TIMEFRAMES,
            capabilities: { enumerate: true, stream: false, symbolInfo: true },
        };
    }

    /** Fetch (once) and cache the futures market list. Rejects if the API is unreachable. */
    markets(): Promise<ZebpayMarket[]> {
        if (!this.marketsPromise) {
            this.marketsPromise = this.request('GET', '/exchange/exchangeInfo')
                .then((body) => {
                    const markets = parseMarkets(body);
                    if (!markets.length) throw new Error('exchangeInfo returned no markets');
                    return markets;
                })
                .catch((e) => {
                    this.marketsPromise = null; // allow a retry later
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
            console.warn(`[zebpay] could not load the market list: ${errText(e)}`);
            return [];
        }
    }

    async getSymbolInfo(ticker: string): Promise<SymbolInfo | undefined> {
        const m = (await this.markets().catch(() => [] as ZebpayMarket[])).find((x) => x.symbol === ticker.toUpperCase());
        const mintick = m?.tickSz ?? (m?.pricePrecision != null && m.pricePrecision < 1 ? m.pricePrecision : undefined);
        return {
            ticker: ticker.toUpperCase(),
            description: m?.baseAsset && m.quoteAsset ? `${m.baseAsset} / ${m.quoteAsset} Perpetual` : undefined,
            type: 'crypto',
            timezone: 'Etc/UTC',
            session: '24x7',
            currency: m?.quoteAsset,
            ...(mintick ? { mintick } : {}),
        } as SymbolInfo;
    }

    async getBars(ticker: string, timeframe: string, range: BarRange): Promise<Bar[]> {
        const interval = TF_TO_INTERVAL[timeframe] ?? TF_TO_INTERVAL[timeframe.toUpperCase()];
        if (!interval) {
            console.warn(`[zebpay] timeframe "${timeframe}" is not supported`);
            return [];
        }
        const pair = ticker.toUpperCase();
        const stepMs = TF_MS[interval]!;
        const wanted = range.limit ?? (range.from != null ? Math.ceil(((range.to ?? Date.now()) - range.from) / stepMs) + 1 : PAGE_LIMIT);
        let endTime = range.to ?? Date.now();
        const out: Bar[] = [];

        try {
            // Page backwards from `endTime` until we have enough bars or reach `from`.
            for (let page = 0; page < MAX_PAGES; page++) {
                const limit = Math.min(PAGE_LIMIT, Math.max(1, wanted - out.length));
                const bars = parseKlines(await this.request('POST', '/market/klines', { pair, interval, endTime, limit }));
                if (!bars.length) break;
                out.push(...bars);
                const oldest = Math.min(...bars.map((b) => b.time));
                if (out.length >= wanted || (range.from != null && oldest <= range.from) || bars.length < limit) break;
                endTime = oldest - 1;
            }
        } catch (e) {
            console.warn(`[zebpay] failed to fetch ${pair} ${interval}: ${errText(e)}`);
        }

        let bars = dedupeSorted(out);
        if (range.from != null) bars = bars.filter((b) => b.time >= range.from! - stepMs);
        if (range.limit != null && bars.length > range.limit) bars = bars.slice(-range.limit);
        return bars;
    }

    private async request(method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown> {
        const res = await fetch(this.baseUrl.replace(/\/$/, '') + path, {
            method,
            headers: { accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
            body: body ? JSON.stringify(body) : undefined,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status} on ${path}`);
        return res.json();
    }
}

function errText(e: unknown): string {
    return e instanceof Error ? e.message : String(e);
}
