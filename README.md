# VelaChart

A charting view built on [Vela](https://github.com/luxalgo/vela) (`@luxalgo/vela`, Apache-2.0).

Right now it renders a **dummy chart**: 1,000 hourly candles of seeded random-walk OHLCV
data (`src/dummyData.ts`), shown in Vela's full workspace (topbar, drawing tools,
indicators picker, volume, range bar). Fully offline: no data provider or API key.

![Dummy chart](docs/screenshot.png)

## Run

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # type-check + production bundle in dist/
```

Pushes to `main` deploy to GitHub Pages via `.github/workflows/deploy.yml`.

```
```

## Where to change things

- `src/dummyData.ts`: the bar generator. Swap it for real bars (`{ time, open, high, low, close, volume }`, time in epoch ms) to chart your own data.
- `src/main.ts`: the `VelaWorkspace` options (symbol label, timeframe, theme).
