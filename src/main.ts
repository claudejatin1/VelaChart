import { VelaWorkspace } from '@luxalgo/vela/workspace';
import { generateDummyBars } from './dummyData';

const bars = generateDummyBars(1000);

// Full chart app (topbar, drawing tools, status line, bottom bar) in single-chart
// mode, fed with offline dummy bars instead of a live data provider.
const workspace = new VelaWorkspace('#chart', {
    layout: false,
    symbol: 'DUMMY',
    timeframe: '60',
    data: bars,
    theme: 'dark',
});

(window as unknown as { workspace: unknown }).workspace = workspace;
