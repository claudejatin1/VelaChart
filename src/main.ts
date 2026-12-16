import { VelaWorkspace } from '@luxalgo/vela/workspace';
import { PineEngine } from '@luxalgo/vela-pinets';
import { generateDummyBars } from './dummyData';
import { installPineEditor } from './pineEditor';

const bars = generateDummyBars(1000);

// Register the "Pine Script" topbar button before the workspace builds its chrome.
installPineEditor();

// Full chart app (topbar, drawing tools, status line, bottom bar) in single-chart
// mode, fed with offline dummy bars instead of a live data provider. Every Vela
// import resolves to the vendored source under vendor/ (see vite.config.ts).
const workspace = new VelaWorkspace('#chart', {
    layout: false,
    symbol: 'DUMMY',
    timeframe: '60',
    data: bars,
    theme: 'dark',
    engines: { pine: () => new PineEngine() },
});

(window as unknown as { workspace: unknown }).workspace = workspace;
