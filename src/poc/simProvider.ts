import type { BarRange, DataProvider, ProviderInfo, SymbolDescriptor, SymbolInfo } from '@luxalgo/vela';
import { generateDummyBars, type Bar } from '../dummyData';

const MINUTE = 60_000;
export const SIM_SYMBOL = 'SIMUSD';

/**
 * Offline 1-minute market with a live tick stream, so orders fill and TP/SL trigger
 * while testing. History is the seeded dummy random walk; ticks continue it.
 */
export class SimProvider implements DataProvider {
    private readonly bars: Bar[];
    private listeners = new Set<(bar: Bar) => void>();
    private tickListeners = new Set<(price: number) => void>();
    private timer: ReturnType<typeof setInterval> | null = null;
    private seed = 7;
    /** Max relative move per tick. */
    volatility = 0.0008;

    constructor() {
        this.bars = generateDummyBars(1500, MINUTE, 100, 11);
    }

    get lastPrice(): number {
        return this.bars[this.bars.length - 1]!.close;
    }

    info(): ProviderInfo {
        return {
            name: 'sim',
            displayName: 'Simulated feed',
            requiresApiKey: false,
            supportedTimeframes: ['1'],
            capabilities: { enumerate: true, stream: true, symbolInfo: true },
        } as ProviderInfo;
    }

    async listSymbols(): Promise<SymbolDescriptor[]> {
        return [{ ticker: SIM_SYMBOL, description: 'Simulated market', type: 'crypto' } as SymbolDescriptor];
    }

    async getSymbolInfo(ticker: string): Promise<SymbolInfo | undefined> {
        return { ticker, description: 'Simulated market', type: 'crypto', timezone: 'Etc/UTC', session: '24x7', mintick: 0.01 } as SymbolInfo;
    }

    async getBars(_ticker: string, _tf: string, range: BarRange): Promise<Bar[]> {
        let out = this.bars;
        if (range.to != null) out = out.filter((b) => b.time <= range.to!);
        if (range.from != null) out = out.filter((b) => b.time >= range.from!);
        if (range.limit != null && out.length > range.limit) out = out.slice(out.length - range.limit);
        return out.map((b) => ({ ...b }));
    }

    subscribe(_ticker: string, _tf: string, onBar: (bar: Bar) => void): () => void {
        this.listeners.add(onBar);
        return () => this.listeners.delete(onBar);
    }

    onTick(cb: (price: number) => void): () => void {
        this.tickListeners.add(cb);
        return () => this.tickListeners.delete(cb);
    }

    get running(): boolean {
        return this.timer != null;
    }

    start(intervalMs = 300): void {
        if (!this.timer) this.timer = setInterval(() => this.tick(), intervalMs);
    }

    stop(): void {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
    }

    /** Move the price by one random step (or to `to`) and stream the forming bar. */
    tick(to?: number): void {
        const last = this.bars[this.bars.length - 1]!;
        const price = to ?? Math.max(0.5, last.close * (1 + (this.rand() - 0.5) * 2 * this.volatility));
        const now = Date.now();
        const barTime = Math.floor(now / MINUTE) * MINUTE;
        let bar: Bar;
        if (barTime > last.time) {
            bar = { time: barTime, open: last.close, high: Math.max(last.close, price), low: Math.min(last.close, price), close: price, volume: 0 };
            this.bars.push(bar);
        } else {
            bar = last;
            bar.close = price;
            bar.high = Math.max(bar.high, price);
            bar.low = Math.min(bar.low, price);
        }
        bar.volume += Math.round(5 + this.rand() * 40);
        for (const l of this.listeners) l({ ...bar });
        for (const l of this.tickListeners) l(price);
    }

    private rand(): number {
        // mulberry32
        let t = (this.seed = (this.seed + 0x6d2b79f5) | 0);
        t = Math.imul(t ^ (t >>> 15), 1 | t);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
}
