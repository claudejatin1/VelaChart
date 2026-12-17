# VelaChart

A charting view built on [Vela](https://github.com/luxalgo/vela), with Vela's source
code vendored into `vendor/` so we can change it directly (no `@luxalgo/*` npm packages).

- **Delta Exchange India perpetuals** (`src/deltaProvider.ts`): the symbol search lists every
  live perpetual from `GET /v2/products?contract_types=perpetual_futures`; candles come from
  `GET /v2/history/candles` (`resolution, symbol, start, end` in seconds), paged backwards for
  history and polled for the forming bar. Opens on BTCUSD 15m.
  Requests go through the [ChartBE](https://github.com/claudejatin1/ChartBE) CORS proxy at
  `https://chartbe.onrender.com/delta/...` (base set via `VITE_API_BASE_URL` in the deploy
  workflow). Add `?api=<url>` to the page URL to use a different ChartBE instance.
- **ZebPay** (`src/zebpayProvider.ts`) is kept but unused: ZebPay's Cloudflare blocks
  datacenter IPs, including Render's.
- **Fallback**: if the API can't be reached, the chart shows seeded dummy data
  (`src/dummyData.ts`) and a notice.
- **Custom Pine Script**: the **Pine Script** button in the topbar opens an editor. Paste
  or write a v4/v5/v6 indicator (v4 is converted to v5 automatically) and click **Add to chart** (or Ctrl/⌘+Enter). Compile and
  runtime errors show in the editor. The last script is kept in localStorage.

![Chart with a custom Pine Script indicator](docs/screenshot.png)

## Strategy backtester

`backtester.html` (topbar button **Backtester**, or `/VelaChart/backtester.html`) runs a Pine
Script `strategy()` (v4, v5 or v6) on the chart's Delta Exchange candles. Pick the symbol and
timeframe in the chart's top bar, the history depth and optional overrides (initial capital,
order size % of equity, commission %) in the side panel, and press **Run backtest**. Buy and
sell fills are drawn on the chart; below it are ROI, win rate, profit factor, max drawdown,
average trade, long/short breakdown, Sharpe/Sortino, buy & hold, a list of trades (click a
row to jump to it on the chart) and the equity curve. Orders are simulated by the vendored
PineTS strategy broker, which follows TradingView's Strategy Tester rules.

![Strategy backtester](docs/backtester.png)

## Run

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # type-check + production bundle in dist/
```

Pushes to `main` deploy to GitHub Pages via `.github/workflows/deploy.yml`.

## Layout

- `src/main.ts`: creates the `VelaWorkspace`, registers the ZebPay provider and the Pine engine.
- `src/zebpayProvider.ts`: the ZebPay data provider.
- `src/backtester/`: the strategy backtester page (`main.ts`), its metrics, examples and styles.
- `src/pineEditor.ts`: the Pine Script editor dialog and its topbar button.
- `src/dummyData.ts`: the bar generator. Swap it for real bars
  (`{ time, open, high, low, close, volume }`, time in epoch ms).
- `vendor/`: upstream source for Vela, the Vela Pine adapter and PineTS. See
  [vendor/README.md](vendor/README.md) for versions, licenses and how imports are wired.

## License note

`vendor/vela` is Apache-2.0. `vendor/vela-pinets` and `vendor/pinets` are AGPL-3.0, so this
app as a whole is distributed under AGPL-3.0 and its source must stay available to users
(PineTS also offers a commercial license).
