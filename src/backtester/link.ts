import { registerIcon, registerWidgetAction } from '@luxalgo/vela/plugin';
import { pageHref } from '../dataSource';

registerIcon(
    'backtest-flask',
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 20h18M6 16l4-5 3 3 5-7"/><path d="M15 7h3v3"/></svg>',
);

/** Topbar button on the main chart that opens the strategy backtester page. */
export function installBacktesterLink(): void {
    registerWidgetAction({
        id: 'velachart.backtester',
        target: 'topbar',
        label: 'Backtester',
        icon: 'backtest-flask',
        align: 'left',
        run: () => {
            location.href = pageHref('backtester.html');
        },
    });
}
