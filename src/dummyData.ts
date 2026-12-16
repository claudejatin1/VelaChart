export interface Bar {
    time: number; // bar open time, epoch ms
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
}

/** Small seeded PRNG so the dummy chart looks the same on every load. */
function mulberry32(seed: number): () => number {
    return () => {
        seed |= 0;
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * Generate a random-walk OHLCV series ending at the current hour.
 * Offline only: no provider, no network.
 */
export function generateDummyBars(count = 1000, intervalMs = 60 * 60 * 1000, startPrice = 100, seed = 42): Bar[] {
    const rand = mulberry32(seed);
    const end = Math.floor(Date.now() / intervalMs) * intervalMs;
    const start = end - (count - 1) * intervalMs;
    const bars: Bar[] = [];
    let price = startPrice;
    let drift = 0;

    for (let i = 0; i < count; i++) {
        // Slowly changing trend plus noise gives believable swings.
        drift = drift * 0.98 + (rand() - 0.5) * 0.002;
        const volatility = price * (0.004 + rand() * 0.008);
        const open = price;
        const close = Math.max(1, open * (1 + drift) + (rand() - 0.5) * volatility);
        const high = Math.max(open, close) + rand() * volatility * 0.6;
        const low = Math.max(0.5, Math.min(open, close) - rand() * volatility * 0.6);
        const volume = Math.round(500 + rand() * 1500 + (Math.abs(close - open) / price) * 200000);
        bars.push({ time: start + i * intervalMs, open, high, low, close, volume });
        price = close;
    }
    return bars;
}
