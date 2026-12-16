# VelaChart

A charting view built on [Vela](https://github.com/luxalgo/vela), with Vela's source
code vendored into `vendor/` so we can change it directly (no `@luxalgo/*` npm packages).

- **Dummy data**: 1,000 hourly candles of seeded random-walk OHLCV (`src/dummyData.ts`),
  shown in Vela's full workspace (topbar, drawing tools, indicators, volume, range bar).
  Fully offline.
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

- `src/main.ts`: creates the `VelaWorkspace` and registers the Pine engine.
- `src/pineEditor.ts`: the Pine Script editor dialog and its topbar button.
- `src/dummyData.ts`: the bar generator. Swap it for real bars
  (`{ time, open, high, low, close, volume }`, time in epoch ms).
- `vendor/`: upstream source for Vela, the Vela Pine adapter and PineTS. See
  [vendor/README.md](vendor/README.md) for versions, licenses and how imports are wired.

## License note

`vendor/vela` is Apache-2.0. `vendor/vela-pinets` and `vendor/pinets` are AGPL-3.0, so this
app as a whole is distributed under AGPL-3.0 and its source must stay available to users
(PineTS also offers a commercial license).
