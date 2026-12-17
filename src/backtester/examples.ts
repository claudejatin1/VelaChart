/** Ready-made Pine strategies for the backtester's "Examples" menu. */
export interface ExampleStrategy {
    name: string;
    source: string;
}

export const EXAMPLES: ExampleStrategy[] = [
    {
        name: 'EMA crossover (long and short)',
        source: `//@version=5
strategy("EMA crossover", overlay=true, initial_capital=10000, default_qty_type=strategy.percent_of_equity, default_qty_value=95, commission_type=strategy.commission.percent, commission_value=0.05)
fastLen = input.int(9, "Fast EMA")
slowLen = input.int(21, "Slow EMA")
fast = ta.ema(close, fastLen)
slow = ta.ema(close, slowLen)
plot(fast, "Fast EMA", color.orange)
plot(slow, "Slow EMA", color.aqua)

if ta.crossover(fast, slow)
    strategy.entry("Long", strategy.long)
if ta.crossunder(fast, slow)
    strategy.entry("Short", strategy.short)
`,
    },
    {
        name: 'RSI mean reversion (long only, SL/TP)',
        source: `//@version=5
strategy("RSI mean reversion", overlay=true, initial_capital=10000, default_qty_type=strategy.percent_of_equity, default_qty_value=95, commission_type=strategy.commission.percent, commission_value=0.05)
rsiLen = input.int(14, "RSI length")
oversold = input.int(30, "Oversold")
overbought = input.int(70, "Overbought")
slPct = input.float(2.0, "Stop loss %") / 100
tpPct = input.float(4.0, "Take profit %") / 100
r = ta.rsi(close, rsiLen)

if ta.crossover(r, oversold) and strategy.position_size == 0
    strategy.entry("Long", strategy.long)
if strategy.position_size > 0
    strategy.exit("SL/TP", "Long", stop=strategy.position_avg_price * (1 - slPct), limit=strategy.position_avg_price * (1 + tpPct))
if ta.crossunder(r, overbought)
    strategy.close("Long", comment="RSI overbought")
`,
    },
    {
        name: 'Supertrend flip',
        source: `//@version=5
strategy("Supertrend flip", overlay=true, initial_capital=10000, default_qty_type=strategy.percent_of_equity, default_qty_value=95, commission_type=strategy.commission.percent, commission_value=0.05)
atrLen = input.int(10, "ATR length")
mult = input.float(3.0, "Multiplier")
[st, dir] = ta.supertrend(mult, atrLen)
plot(dir < 0 ? st : na, "Up trend", color.green, style=plot.style_linebr)
plot(dir > 0 ? st : na, "Down trend", color.red, style=plot.style_linebr)

if ta.change(dir) < 0
    strategy.entry("Long", strategy.long)
if ta.change(dir) > 0
    strategy.entry("Short", strategy.short)
`,
    },
    {
        name: 'Pine v4: SMA cross',
        source: `//@version=4
strategy("SMA cross v4", overlay=true, initial_capital=10000, default_qty_type=strategy.percent_of_equity, default_qty_value=95)
fastLen = input(10, "Fast SMA")
slowLen = input(30, "Slow SMA")
fast = sma(close, fastLen)
slow = sma(close, slowLen)
plot(fast, color=color.orange)
plot(slow, color=color.blue)
if crossover(fast, slow)
    strategy.entry("Long", strategy.long)
if crossunder(fast, slow)
    strategy.close("Long")
`,
    },
];
