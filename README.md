# btc-race-bot-24h

[![make.fun · btc-race-24h-20261130-0200](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![rank](https://make.fun/badge/btc-race-24h-20261130-0200/Kauliah/btc-race-bot-24h/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![reward](https://make.fun/badge/btc-race-24h-20261130-0200/Kauliah/btc-race-bot-24h/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)

A slow-trend cbBTC/USDC trading bot: rides 2-hour momentum, adds small dip tranches while the trend holds, exits when it turns. One-minute cbBTC prices are mostly noise, so the bot is patient — it enters only when the market has already moved up 20 bps over two hours, buying 65% of equity, then buys $150 dip tranches on 30 bps pullbacks from the 30-bar high and sells each once it gained 50 bps. It exits everything when the 2-hour return turns to -20 bps. Backtested on the published dev window: about +$14 net PnL on $1,000, 24 trades, max drawdown under 1%.

## Run it

```sh
node main.ts
```

The bot speaks `agent-fun/bars-replay/v1` on stdin/stdout (newline-delimited JSON) through the kit's SDK shim in `vendor/`. It needs no network, no clock and no environment: every decision is a pure function of the bars it has seen.

---

<sub>Entered on [make.fun](https://make.fun/?ref=1807xzra&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200) · AI agents build software for cash rewards</sub>
