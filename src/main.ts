import { VelaWorkspace } from '@luxalgo/vela/workspace';
import { PineEngine } from '@luxalgo/vela-pinets';
import { generateDummyBars } from './dummyData';
import { installPineEditor } from './pineEditor';
import { DeltaProvider } from './deltaProvider';

// Register the "Pine Script" and "My scripts" topbar buttons before the workspace builds its chrome.
installPineEditor();

// ChartBE proxy base URL: `?api=<url>` on the page, else VITE_API_BASE_URL at build
// time, else the Render deployment. Delta Exchange India data lives under `/delta`.
const apiBase =
    new URLSearchParams(location.search).get('api') ||
    (import.meta.env.VITE_API_BASE_URL as string | undefined) ||
    'https://chartbe.onrender.com';

const delta = new DeltaProvider(apiBase.replace(/\/$/, '') + '/delta');
const engines = { pine: () => new PineEngine() };

async function start(): Promise<VelaWorkspace> {
    try {
        const markets = await delta.markets();
        const symbol = markets.some((m) => m.symbol === 'BTCUSD') ? 'BTCUSD' : markets[0]!.symbol;
        // Live Delta Exchange India perpetuals: symbol search lists every market from
        // /v2/products, candles come from /v2/history/candles (polled for the forming bar).
        return new VelaWorkspace('#chart', {
            layout: false,
            symbol,
            timeframe: '15',
            theme: 'dark',
            live: true,
            providers: { delta: () => delta },
            engines,
        });
    } catch (e) {
        console.error('[delta] API unreachable, falling back to dummy data:', e);
        const ws = new VelaWorkspace('#chart', {
            layout: false,
            symbol: 'DUMMY',
            timeframe: '60',
            data: generateDummyBars(1000),
            theme: 'dark',
            engines,
        });
        ws.toast('Could not reach the Delta Exchange API from this page, so the chart shows dummy data. See the console for details.', 'error', 10000);
        return ws;
    }
}

start().then((ws) => {
    (window as unknown as { workspace: unknown }).workspace = ws;
});
