# Solana Token Research Agent

An AI research agent that monitors Solana tokens with live **CoinGecko API** data and produces a ranked daily watchlist with plain-language explanations.

Built for the **CoinGecko API × Superteam "Long Tail" Solana Hackathon (1–15 Dec 2026), AI Agents track** — agents that research, monitor, decide and act on live CoinGecko data.

![Dashboard](docs/dashboard-top.png)

## What it does

Every run, the agent:

1. **Fetches** trending pools and new pools on Solana from CoinGecko onchain API.
2. **Dedupes** by token (keeps the deepest pool per token) and **scores** each pool with a transparent formula — every input is shown next to the score, no black box.
3. **Enriches** the top 10 with token info (name, symbol, supply, launchpad status) and 24h hourly OHLCV for sparklines.
4. **Writes** a ranked top-10 watchlist: score, score breakdown, one-line plain-language reason, and risk flags per token. Runs are saved to a local JSON history file and the agent's reasoning is appended to a log.
5. **Serves a dashboard** (single page + tiny Node server) showing the latest watchlist, score breakdowns, 24h charts, and the reasoning log — with a "Run agent now" button.

### The score (out of 100)

| Component | Points | Input (CoinGecko onchain pool data) |
|---|---|---|
| Liquidity | 25 | Pool reserve in USD, log scale (full marks ≥ $100k) |
| Volume | 25 | 24h volume in USD, log scale (full marks ≥ $1M) |
| Momentum | 20 | 24h price change, clamped −50%…+100% |
| Activity | 15 | Unique 24h traders, log scale |
| Maturity | 15 | Pool age — older pools score higher |

Risk flags are generated from the same data: low liquidity, very new pool, sharp 24h drop, more sellers than buyers, micro-cap, very low volume.

> This is research, not financial advice. High scores mean "a lot is happening" — new, fast-moving pools carry real risk, and the dashboard says so.

## Quick start

Requires **Node.js 18+** (built and tested on Node 22). No dependencies to install — plain Node + `fetch`.

```bash
git clone https://github.com/mazireal/solana-token-research-agent.git
cd solana-token-research-agent
cp .env.example .env
# paste your CoinGecko API key into .env (get one at https://www.coingecko.com/en/api)
#   - a free Demo key works for the onchain endpoints used here
#   - the hackathon Analyst key (500k calls, 500 RPM) works too

# Run the agent once (writes data/watchlist.json):
node agent.mjs

# Start the dashboard:
node server.mjs
# open http://localhost:3000
```

One command does both: `npm start` starts the dashboard (press **Run agent now** in the page to refresh with live data). Or run the agent on a schedule, e.g. `node agent.mjs` from cron — each run appends to `data/history/` and `data/log.jsonl`.

## How CoinGecko API is used

Base URL: `https://pro-api.coingecko.com/api/v3` (header `x-cg-pro-api-key`). All calls are onchain endpoints with network id `solana`:

| Endpoint | Used for |
|---|---|
| `GET /onchain/networks/solana/trending_pools` | The 20 hottest Solana pools right now |
| `GET /onchain/networks/solana/new_pools` | The 20 newest Solana pools |
| `GET /onchain/networks/solana/tokens/{mint}` | Token name, symbol, supply, FDV, launchpad/graduation status |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/hour?aggregate=1&limit=24` | 24 hourly candles for the dashboard sparklines |

A run makes ~22 API calls and takes ~10 seconds. CoinGecko data is the product: the score, the reasons, the risk flags and the charts are all computed from it, and the dashboard attributes the data to CoinGecko wherever it is shown.

## How Solana is used

- All research is **on Solana**: pools, tokens and trades are Solana onchain data (DEXes such as PumpSwap, Raydium, Orca, Meteora).
- Every watchlist row links to the token on **Solscan** and the pool on **GeckoTerminal** so a reader can verify the token onchain.
- Pool age, trader counts and buy/sell counts come from Solana onchain activity.

## Project structure

```
agent.mjs        — the agent: fetch → dedupe → score → enrich → write watchlist
score.mjs        — transparent scoring, risk flags, plain-language reasons
server.mjs       — tiny dashboard server (no dependencies)
public/          — dashboard: index.html, app.js, style.css
data/watchlist.json   — latest run (sample included so the dashboard works before the first run)
data/history/    — one JSON file per run (gitignored)
data/log.jsonl   — agent reasoning log (gitignored)
docs/            — dashboard screenshots
```

## Screenshots

![Dashboard — ranked watchlist](docs/dashboard-top.png)

![Dashboard — score explainer and reasoning log](docs/dashboard-bottom.png)

## License

MIT. Data: [CoinGecko API](https://www.coingecko.com/en/api) — attribution per the CoinGecko brand guide wherever data is displayed.
