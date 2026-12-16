import { VelaWorkspace } from '@luxalgo/vela/workspace';
import { PineEngine } from '@luxalgo/vela-pinets';
import { generateDummyBars } from './dummyData';
import { installPineEditor } from './pineEditor';
import { ZEBPAY_DEFAULT_BASE_URL, ZebpayProvider } from './zebpayProvider';

// Register the "Pine Script" topbar button before the workspace builds its chrome.
installPineEditor();

// ZebPay API base URL: `?api=<url>` on the page, else VITE_ZEBPAY_BASE_URL at build
// time, else ZebPay directly. Point it at a CORS proxy if the browser is blocked.
const apiBase =
    new URLSearchParams(location.search).get('api') ||
    (import.meta.env.VITE_ZEBPAY_BASE_URL as string | undefined) ||
    ZEBPAY_DEFAULT_BASE_URL;

const zebpay = new ZebpayProvider(apiBase);
const engines = { pine: () => new PineEngine() };

async function start(): Promise<VelaWorkspace> {
    try {
        const markets = await zebpay.markets();
        const symbol = markets.some((m) => m.symbol === 'BTCUSDT') ? 'BTCUSDT' : markets[0]!.symbol;
        // Live ZebPay futures: symbol search lists every market from exchangeInfo,
        // candles come from /market/klines (polled for the forming bar).
        return new VelaWorkspace('#chart', {
            layout: false,
            symbol,
            timeframe: '15',
            theme: 'dark',
            live: true,
            providers: { zebpay: () => zebpay },
            engines,
        });
    } catch (e) {
        console.error('[zebpay] API unreachable, falling back to dummy data:', e);
        const ws = new VelaWorkspace('#chart', {
            layout: false,
            symbol: 'DUMMY',
            timeframe: '60',
            data: generateDummyBars(1000),
            theme: 'dark',
            engines,
        });
        ws.toast('Could not reach the ZebPay API from this page, so the chart shows dummy data. See the console for details.', 'error', 10000);
        return ws;
    }
}

start().then((ws) => {
    (window as unknown as { workspace: unknown }).workspace = ws;
});
