/**
 * Transparent scoring for Solana pools.
 *
 * Every point is explained: the dashboard shows each component next to the
 * total, so the score is never a black box. All inputs come from CoinGecko
 * onchain pool attributes (see agent.mjs).
 *
 * Total = 100 points
 *   liquidity  25  — how deep the pool is (reserve in USD, log scale)
 *   volume     25  — 24h trading volume (log scale)
 *   momentum   20  — 24h price change, clamped to [-50%, +100%]
 *   activity   15  — unique 24h traders (log scale)
 *   maturity   15  — pool age; older pools are less likely to be a flash rug
 */

const log10 = (n) => Math.log10(Math.max(n, 1));

export function scorePool(a, nowMs) {
  const reserve = parseFloat(a.reserve_in_usd || '0');
  const vol24 = parseFloat(a.volume_usd?.h24 || '0');
  const chg24 = parseFloat(a.price_change_percentage?.h24 || '0');
  const traders = a.transactions?.h24?.unique_traders ?? 0;
  const createdMs = Date.parse(a.pool_created_at || nowMs);
  const ageHours = Math.max(0, (nowMs - createdMs) / 3_600_000);

  const liquidity = Math.min(25, (25 * log10(reserve)) / log10(100_000));
  const volume = Math.min(25, (25 * log10(vol24)) / log10(1_000_000));
  const momentum = ((Math.min(100, Math.max(-50, chg24)) + 50) / 150) * 20;
  const activity = Math.min(15, (15 * log10(traders)) / log10(5_000));
  const maturity = ageHours < 1 ? 2 : ageHours < 6 ? 5 : ageHours < 24 ? 8 : ageHours < 168 ? 12 : 15;

  const total = liquidity + volume + momentum + activity + maturity;
  return {
    total: Math.round(total * 10) / 10,
    breakdown: {
      liquidity: round1(liquidity),
      volume: round1(volume),
      momentum: round1(momentum),
      activity: round1(activity),
      maturity,
    },
    inputs: { reserve, vol24, chg24, traders, ageHours: round1(ageHours) },
  };
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

/** Plain-language risk flags, each with its trigger value. */
export function riskFlags(a, scored) {
  const { reserve, vol24, chg24, ageHours } = scored.inputs;
  const buys = a.transactions?.h24?.buys ?? 0;
  const sells = a.transactions?.h24?.sells ?? 0;
  const m5 = parseFloat(a.price_change_percentage?.m5 || '0');
  const fdv = parseFloat(a.fdv_usd || '0');
  const flags = [];
  if (reserve < 10_000) flags.push(`Low liquidity ($${fmt(reserve)} reserve) — price is easy to move`);
  if (ageHours < 24) flags.push(`Very new pool (${fmtAge(ageHours)} old) — high rug / volatility risk`);
  if (chg24 < -20) flags.push(`Down ${chg24.toFixed(1)}% in 24h — sharp fall`);
  if (sells > buys * 1.5 && sells > 20) flags.push(`More sellers than buyers in 24h (${sells} sells vs ${buys} buys)`);
  if (m5 < -10) flags.push(`Dropping fast in the last 5 minutes (${m5.toFixed(1)}%)`);
  if (fdv > 0 && fdv < 50_000) flags.push(`Micro-cap (FDV $${fmt(fdv)})`);
  if (vol24 < 5_000) flags.push(`Very low 24h volume ($${fmt(vol24)}) — hard to exit`);
  return flags;
}

/** One-line plain-language reason, built from the strongest signals. */
export function reasonLine(a, scored) {
  const { reserve, vol24, chg24, traders, ageHours } = scored.inputs;
  const parts = [];
  if (vol24 >= 100_000) parts.push(`strong 24h volume ($${fmt(vol24)})`);
  else if (vol24 >= 10_000) parts.push(`decent 24h volume ($${fmt(vol24)})`);
  if (reserve >= 50_000) parts.push(`deep liquidity ($${fmt(reserve)} reserve)`);
  else if (reserve >= 10_000) parts.push(`reasonable liquidity ($${fmt(reserve)})`);
  if (chg24 >= 20) parts.push(`up ${chg24.toFixed(1)}% in 24h`);
  else if (chg24 >= 5) parts.push(`up ${chg24.toFixed(1)}% in 24h`);
  else if (chg24 <= -20) parts.push(`down ${Math.abs(chg24).toFixed(1)}% in 24h — falling, not rising`);
  if (traders >= 1_000) parts.push(`${fmt(traders)} traders in 24h`);
  if (ageHours < 6) parts.push(`brand-new pool (${fmtAge(ageHours)} old)`);
  else if (ageHours >= 168) parts.push(`established pool (${fmtAge(ageHours)} old)`);
  const head = parts.slice(0, 3).join('; ');
  return head ? head.charAt(0).toUpperCase() + head.slice(1) + '.' : 'No strong signal either way.';
}

export function fmt(n) {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(2) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'k';
  return String(Math.round(n));
}

export function fmtAge(hours) {
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`;
  if (hours < 24) return `${Math.round(hours)}h`;
  return `${(hours / 24).toFixed(1)}d`;
}
