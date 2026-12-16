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

- **AI backtesting** (`/backtest/` and `/result/`): a chat page where you attach your scripts
  (Pine strategies, indicators or plain-language rules) and ask Claude for backtests. ChartBE
  forwards the chat to Claude, which runs the strategy on Delta candles through ChartBE's
  backtest MCP server (PineTS engine) and explains the numbers. Each run gets a
  **View full results** link to `/result/?id=…`: equity and drawdown curves, price with trade
  markers, performance tables, the trade list (CSV export) and the script. Open it from the
  chart's **AI Backtest** topbar button, or **Backtest with AI** in the Pine editor.
  Scripts, the conversation and results are kept in localStorage.

![Chart with a custom Pine Script indicator](docs/screenshot.png)

![AI backtest chat](docs/ai-backtest-chat.png)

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
- `src/pineEditor.ts`: the Pine Script editor dialog and its topbar button.
- `src/backtest/`: the AI backtest chat (`chat.ts`) and results page (`result.ts`, SVG charts in
  `charts.ts`); entry HTML in `backtest/` and `result/`.
- `src/dummyData.ts`: the bar generator. Swap it for real bars
  (`{ time, open, high, low, close, volume }`, time in epoch ms).
- `vendor/`: upstream source for Vela, the Vela Pine adapter and PineTS. See
  [vendor/README.md](vendor/README.md) for versions, licenses and how imports are wired.

## License note

`vendor/vela` is Apache-2.0. `vendor/vela-pinets` and `vendor/pinets` are AGPL-3.0, so this
app as a whole is distributed under AGPL-3.0 and its source must stay available to users
(PineTS also offers a commercial license).
