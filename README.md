# VelaChart

A charting view built on [Vela](https://github.com/luxalgo/vela), with Vela's source
code vendored into `vendor/` so we can change it directly (no `@luxalgo/*` npm packages).

- **ZebPay futures data** (`src/zebpayProvider.ts`): the symbol search lists every market
  from `GET futuresbe.zebpay.com/exchange/exchangeInfo`; candles come from
  `POST futuresbe.zebpay.com/market/klines` (`{ pair, interval, endTime, limit }`), paged
  backwards for history and polled for the forming bar. Opens on BTCUSDT 15m.
  The GitHub Pages build routes these through the [ChartBE](https://github.com/claudejatin1/ChartBE)
  CORS proxy at `https://chartbe.onrender.com` (set via `VITE_ZEBPAY_BASE_URL` in the deploy
  workflow). Add `?api=<url>` to the page URL to use a different proxy.
- **Fallback**: if the ZebPay API can't be reached, the chart shows seeded dummy data
  (`src/dummyData.ts`) and a notice.
- **Custom Pine Script**: the **Pine Script** button in the topbar opens an editor. Paste
  or write a v5/v6 indicator and click **Add to chart** (or Ctrl/⌘+Enter). Compile and
  runtime errors show in the editor. The last script is kept in localStorage.

![Chart with a custom Pine Script indicator](docs/screenshot.png)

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
- `src/dummyData.ts`: the bar generator. Swap it for real bars
  (`{ time, open, high, low, close, volume }`, time in epoch ms).
- `vendor/`: upstream source for Vela, the Vela Pine adapter and PineTS. See
  [vendor/README.md](vendor/README.md) for versions, licenses and how imports are wired.

## License note

`vendor/vela` is Apache-2.0. `vendor/vela-pinets` and `vendor/pinets` are AGPL-3.0, so this
app as a whole is distributed under AGPL-3.0 and its source must stay available to users
(PineTS also offers a commercial license).
