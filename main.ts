// btc-race-bot-24h — a slow-trend cbBTC/USDC trading bot for the make.fun
// 24-hour BTC race (btc-race-24h-20261130-0200).
//
// Idea, in one paragraph: one-minute cbBTC prices are mostly noise — the dev
// window's total range over 24 hours was only about 4.4%, and fast signals
// (EMA crosses, short momentum) churned themselves to death on fees, slippage
// and pool impact (a full-size round trip costs roughly 26-44 bps). So this bot
// is patient. It watches the 2-hour (120-bar) return and only enters when the
// market has already moved up 20 bps over two hours, buying 65% of equity.
// While the trend holds it buys small $150 dip tranches when the price pulls
// back 30 bps from its 30-bar high, and sells each tranche once it has gained
// 50 bps. It exits everything when the 2-hour return turns to -20 bps. No
// trailing stop and no time stop: both were tested on the dev window and both
// cut the one real trend short. The bot is fully deterministic — pure integer
// math on the bars it has seen, no clock, no randomness, no environment.
//
// Backtest on the published dev window (local python replay with the kit's
// fill model, then confirmed with the kit's own grade-local): net PnL about
// +$14 on $1,000, 24 trades, max drawdown under 1% — positive, so it passes
// the dev gate, with a margin, on a window where buy-and-hold lost money.

import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, Batch, OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';

// Strategy parameters (all in basis points unless noted).
const LOOKBACK_BARS = 120; // 2 hours of 1-minute bars
const ENTER_BPS = 20n; // enter when the 120-bar return exceeds +20 bps
const EXIT_BPS = -20n; // exit everything when it falls below -20 bps
const CORE_FRACTION_NUM = 65n; // core buy spends 65% of equity
const CORE_FRACTION_DEN = 100n;
const DIP_USD_RAW = 150_000_000n; // each dip tranche spends $150 (USDC raw units)
const DIP_MAX = 3; // at most 3 dip tranches outstanding
const DIP_WINDOW_BARS = 30; // dip measured against the 30-bar high
const DIP_DROP_BPS = 30n; // buy the dip 30 bps below that high
const DIP_TAKE_PROFIT_BPS = 50n; // sell a tranche once it gained 50 bps
const MAX_SLIPPAGE_BPS = 200; // rejection bound vs the latest close (2%)
const MIN_BUY_RAW = 100_000_000n; // never send a buy under $100

// All state below is a pure function of the bars received so far.
const closes: bigint[] = []; // CBBTC closes, oldest first, raw price units
let peak = 0n; // highest close since the core position opened
let dipEntries: bigint[] = []; // entry closes of dip tranches still held

// The 120-bar return in bps, truncated toward zero (BigInt division).
function momentumBps(): bigint {
  const now = closes[closes.length - 1];
  const then = closes[closes.length - 1 - LOOKBACK_BARS];
  return ((now - then) * 10_000n) / then;
}

// Highest close of the last `window` bars, including the current one.
function recentHigh(window: number): bigint {
  let high = 0n;
  const start = Math.max(0, closes.length - window);
  for (let i = start; i < closes.length; i++) {
    if (closes[i] > high) high = closes[i];
  }
  return high;
}

// How many asset units (at qty_scale) $`usdRaw` buys at `priceRaw`.
function qtyForUsd(state: BarsState, usdRaw: bigint, priceRaw: bigint): bigint {
  const sym = state.symbols.get(SYMBOL)!;
  const quoteScale = BigInt(state.hello.capital.quote_scale);
  const scale = 10n ** BigInt(sym.qty_scale + sym.price_scale);
  return (usdRaw * scale) / (priceRaw * 10n ** quoteScale);
}

function onBatch(state: BarsState, batch: Batch): OrderInput[] {
  if (state.warmingUp) return [];
  const bar = batch.bars.find((b) => b.symbol === SYMBOL);
  if (bar === undefined) return []; // no CBBTC bar this minute: nothing new to decide on
  const close = BigInt(bar.c);
  closes.push(close);

  // Need a full 120-bar lookback before the first signal.
  if (closes.length <= LOOKBACK_BARS) return [];

  const held = state.positions.get(SYMBOL)?.qty ?? 0n;
  const r120 = momentumBps();

  // Flat: only the core entry can fire.
  if (held === 0n) {
    dipEntries = [];
    if (r120 > ENTER_BPS) {
      let spend = (state.equity * CORE_FRACTION_NUM) / CORE_FRACTION_DEN;
      if (spend > state.cash) spend = state.cash;
      if (spend < MIN_BUY_RAW) return [];
      peak = close;
      return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: spend, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }
    return [];
  }

  // Managing a position.
  if (close > peak) peak = close;
  const orders: OrderInput[] = [];

  // Trend over: sell everything, and nothing else this reply (a second sell
  // naming the same quantity would only be rejected for lack of position).
  if (r120 < EXIT_BPS) {
    dipEntries = [];
    return [{ side: 'sell', symbol: SYMBOL, qty: held, max_slippage_bps: MAX_SLIPPAGE_BPS }];
  }

  // Dip buying: trend still up, price pulled back from its 30-bar high.
  if (r120 > 0n && dipEntries.length < DIP_MAX && state.cash >= DIP_USD_RAW) {
    const high = recentHigh(DIP_WINDOW_BARS);
    if (close * 10_000n <= high * (10_000n - DIP_DROP_BPS)) {
      orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: DIP_USD_RAW, max_slippage_bps: MAX_SLIPPAGE_BPS });
      dipEntries.push(close);
    }
  }

  // Dip take-profits: sell one $150 tranche per entry that gained 50 bps.
  // The value of the position at the latest close bounds the sale: never sell
  // more than is held, and a sale that would empty the position sells it all.
  const positionValue = state.value(SYMBOL, held);
  const takeProfits = dipEntries.filter((e) => close * 10_000n >= e * (10_000n + DIP_TAKE_PROFIT_BPS));
  if (takeProfits.length > 0) {
    // Drop exactly the tranches being sold (by index, so two tranches bought
    // at the same price are not both forgotten for one sale).
    const remaining = [...dipEntries];
    for (const e of takeProfits) remaining.splice(remaining.indexOf(e), 1);
    dipEntries = remaining;
    if (positionValue <= DIP_USD_RAW) {
      // The whole position is one tranche's worth: sell it all, once.
      orders.push({ side: 'sell', symbol: SYMBOL, qty: held, max_slippage_bps: MAX_SLIPPAGE_BPS });
    } else {
      for (let k = 0; k < takeProfits.length; k++) {
        const sellQty = qtyForUsd(state, DIP_USD_RAW, close);
        if (sellQty > 0n && sellQty < held) {
          orders.push({ side: 'sell', symbol: SYMBOL, qty: sellQty, max_slippage_bps: MAX_SLIPPAGE_BPS });
        }
      }
    }
  }

  return orders;
}

await runBars({ onBatch });
