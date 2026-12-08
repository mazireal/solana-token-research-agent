/**
 * Solana Token Research Agent — CoinGecko API x Superteam "Long Tail" hackathon
 * AI Agents track.
 *
 * What it does, every run:
 *   1. Fetches trending + new pools on Solana from CoinGecko onchain API.
 *   2. Dedupes by token (keeps the deepest pool per token) and scores each
 *      pool with a transparent formula (see score.mjs — every input is shown
 *      next to the score, no black box).
 *   3. Enriches the top 10 with token info and 24h hourly OHLCV for charts.
 *   4. Writes data/watchlist.json (latest run) + data/history/<ts>.json
 *      (every run, kept locally) and appends reasoning lines to data/log.jsonl.
 *
 * Run:  node agent.mjs        (needs COINGECKO_API_KEY in env or .env)
 * Data: CoinGecko Pro API v3, onchain endpoints, network id "solana".
 */

import { readFileSync, writeFileSync, mkdirSync, appendFileSync, existsSync } from 'node:fs';
import { scorePool, riskFlags, reasonLine, fmt } from './score.mjs';

const BASE = 'https://pro-api.coingecko.com/api/v3';
const DATA_DIR = new URL('./data/', import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- config: read the key from env, else from .env (never from the repo) ---
function loadKey() {
  if (process.env.COINGECKO_API_KEY) return process.env.COINGECKO_API_KEY.trim();
  const envPath = new URL('./.env', import.meta.url).pathname;
  if (existsSync(envPath)) {
    for (const line of readFileSync(envPath, 'utf8').split('\n')) {
      const m = line.match(/^COINGECKO_API_KEY=(.*)$/);
      if (m) return m[1].trim();
    }
  }
  return '';
}

const KEY = loadKey();
if (!KEY) {
  console.error('Missing COINGECKO_API_KEY. Copy .env.example to .env and paste your key,');
  console.error('or export COINGECKO_API_KEY=<your key>. Get a key at https://www.coingecko.com/en/api');
  process.exit(1);
}

const startedAt = Date.now();
const logLines = [];
let apiCalls = 0;
function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  logLines.push(line);
  console.log(line);
}

async function cg(path) {
  apiCalls++;
  const res = await fetch(BASE + path, { headers: { 'x-cg-pro-api-key': KEY } });
  if (!res.ok) throw new Error(`CoinGecko ${path} -> HTTP ${res.status}`);
  return res.json();
}

const num = (v) => parseFloat(v || '0');

async function main() {
  mkdirSync(DATA_DIR + 'history', { recursive: true });
  log('Agent run started — fetching Solana pools from CoinGecko onchain API');

  // 1. Trending + new pools on Solana
  const [trending, fresh] = await Promise.all([
    cg('/onchain/networks/solana/trending_pools'),
    cg('/onchain/networks/solana/new_pools'),
  ]);
  log(`Fetched ${trending.data.length} trending pools + ${fresh.data.length} new pools`);

  // 2. Dedupe by base token mint, keep the deepest pool per token
  const byToken = new Map();
  for (const pool of [...trending.data, ...fresh.data]) {
    const a = pool.attributes;
    const mint = pool.relationships?.base_token?.data?.id?.replace('solana_', '') || a.address;
    const prev = byToken.get(mint);
    if (!prev || num(a.reserve_in_usd) > num(prev.pool.attributes.reserve_in_usd)) {
      byToken.set(mint, { pool, mint });
    }
  }
  const candidates = [...byToken.values()];
  log(`${candidates.length} unique tokens after dedupe (best pool per token kept)`);

  // 3. Score every candidate, rank, take the top 12 for enrichment
  const nowMs = Date.now();
  const scored = candidates
    .map(({ pool, mint }) => ({ pool, mint, scored: scorePool(pool.attributes, nowMs) }))
    .sort((x, y) => y.scored.total - x.scored.total);
  const top = scored.slice(0, 12);
  log(`Scored all candidates; top score ${top[0].scored.total}/100, lowest in top 12: ${top[top.length - 1].scored.total}/100`);

  // 4. Enrich the top 10 with token info + 24h hourly OHLCV (sparklines)
  const watchlist = [];
  for (const [i, { pool, mint, scored: s }] of top.slice(0, 10).entries()) {
    const a = pool.attributes;
    const dex = pool.relationships?.dex?.data?.id || 'unknown';
    const name = a.name || mint;
    let token = null;
    let ohlcv = null;
    try {
      token = await cg(`/onchain/networks/solana/tokens/${mint}`);
      await sleep(120);
      ohlcv = await cg(`/onchain/networks/solana/pools/${a.address}/ohlcv/hour?aggregate=1&limit=24`);
      await sleep(120);
    } catch (e) {
      log(`  enrichment failed for ${name}: ${e.message} (continuing with pool data)`);
    }
    const t = token?.data?.attributes || {};
    const closes = (ohlcv?.data?.attributes?.ohlcv_list || []).map((c) => c[4]);
    const item = {
      rank: i + 1,
      score: s.total,
      breakdown: s.breakdown,
      token: {
        name: t.name || name.split(' / ')[0],
        symbol: t.symbol || name.split(' / ')[0],
        mint,
        image_url: t.image_url || null,
        total_supply: t.normalized_total_supply || null,
      },
      pool: { address: a.address, dex, name: a.name },
      price_usd: num(a.base_token_price_usd),
      price_change: {
        m5: num(a.price_change_percentage?.m5),
        h1: num(a.price_change_percentage?.h1),
        h6: num(a.price_change_percentage?.h6),
        h24: num(a.price_change_percentage?.h24),
      },
      volume_usd_h24: num(a.volume_usd?.h24),
      reserve_usd: num(a.reserve_in_usd),
      fdv_usd: num(a.fdv_usd),
      market_cap_usd: a.market_cap_usd ? num(a.market_cap_usd) : null,
      traders_h24: a.transactions?.h24?.unique_traders ?? 0,
      txns_h24: { buys: a.transactions?.h24?.buys ?? 0, sells: a.transactions?.h24?.sells ?? 0 },
      pool_age_hours: s.inputs.ageHours,
      pool_created_at: a.pool_created_at,
      sparkline: closes,
      reason: reasonLine(a, s),
      risks: riskFlags(a, s),
      links: {
        solscan: `https://solscan.io/token/${mint}`,
        geckoterminal: `https://www.geckoterminal.com/solana/pools/${a.address}`,
      },
    };
    watchlist.push(item);
    log(`  #${i + 1} ${item.token.symbol} — score ${item.score}/100 — ${item.reason} Risks: ${item.risks.length ? item.risks.join(' | ') : 'none flagged'}`);
  }

  // 5. Persist: latest watchlist + per-run history + reasoning log
  const stamp = new Date(startedAt).toISOString().replace(/[:.]/g, '-');
  const result = {
    generated_at: new Date(startedAt).toISOString(),
    run_seconds: Math.round((Date.now() - startedAt) / 1000),
    api_calls: apiCalls,
    pools_scanned: trending.data.length + fresh.data.length,
    unique_tokens: candidates.length,
    source: 'CoinGecko Pro API v3 — onchain endpoints, network solana',
    watchlist,
  };
  writeFileSync(DATA_DIR + 'watchlist.json', JSON.stringify(result, null, 2));
  writeFileSync(`${DATA_DIR}history/${stamp}.json`, JSON.stringify(result, null, 2));
  appendFileSync(DATA_DIR + 'log.jsonl', logLines.join('\n') + '\n');

  log(`Done in ${result.run_seconds}s — ${apiCalls} API calls, watchlist written to data/watchlist.json`);
  log(`Top pick: #1 ${watchlist[0].token.symbol} (${watchlist[0].score}/100) — ${watchlist[0].reason}`);
}

main().catch((e) => {
  console.error('Agent run failed:', e.message);
  process.exit(1);
});
