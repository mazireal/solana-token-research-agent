const $ = (s) => document.querySelector(s);
const fmtUsd = (n) => n == null ? '—' : n >= 1e6 ? '$' + (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? '$' + (n / 1e3).toFixed(1) + 'k' : '$' + n.toFixed(2);
const fmtPrice = (n) => {
  if (n == null) return '—';
  if (n >= 1) return '$' + n.toFixed(2);
  if (n >= 0.01) return '$' + n.toFixed(4);
  return '$' + n.toPrecision(3); // tiny prices: 3 significant figures, e.g. $0.000130
};
const pct = (n) => (n >= 0 ? '+' : '') + n.toFixed(1) + '%';

function drawSpark(canvas, closes) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  if (!closes || closes.length < 2) { ctx.fillStyle = '#64748b'; ctx.font = '11px sans-serif'; ctx.fillText('no chart data', 4, h / 2); return; }
  const min = Math.min(...closes), max = Math.max(...closes);
  const span = max - min || 1;
  const up = closes[closes.length - 1] >= closes[0];
  ctx.strokeStyle = up ? '#4ade80' : '#f87171';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  closes.forEach((v, i) => {
    const x = (i / (closes.length - 1)) * (w - 4) + 2;
    const y = h - 4 - ((v - min) / span) * (h - 8);
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  });
  ctx.stroke();
}

function render(data) {
  $('#generated').innerHTML = `Generated <b>${new Date(data.generated_at).toLocaleString()}</b>`;
  $('#stats').innerHTML = `Scanned <b>${data.pools_scanned}</b> pools · <b>${data.unique_tokens}</b> unique tokens · <b>${data.api_calls}</b> CoinGecko API calls · run took <b>${data.run_seconds}s</b>`;
  const tb = $('#rows');
  tb.innerHTML = '';
  data.watchlist.forEach((w) => {
    const tr = document.createElement('tr');
    const chg = w.price_change.h24;
    const bars = ['liquidity', 'volume', 'momentum', 'activity', 'maturity']
      .map((k) => `<i style="width:${(w.breakdown[k] / { liquidity: 25, volume: 25, momentum: 20, activity: 15, maturity: 15 }[k]) * 100}%" title="${k}: ${w.breakdown[k]}"></i>`)
      .join('');
    tr.innerHTML = `
      <td><b>${w.rank}</b></td>
      <td><div class="token">${w.token.image_url ? `<img src="${w.token.image_url}" alt="" onerror="this.remove()">` : ''}<span>${w.token.symbol}<small>${w.token.name} · ${w.pool.dex}</small></span></div></td>
      <td class="num">${fmtPrice(w.price_usd)}</td>
      <td class="num ${chg >= 0 ? 'up' : 'down'}">${pct(chg)}</td>
      <td class="num">${fmtUsd(w.volume_usd_h24)}</td>
      <td class="num">${fmtUsd(w.reserve_usd)}</td>
      <td><span class="score">${w.score}</span><div class="bars">${bars}</div><span style="font-size:10px;color:#94a3b8">L ${w.breakdown.liquidity} · V ${w.breakdown.volume} · M ${w.breakdown.momentum} · A ${w.breakdown.activity} · Age ${w.breakdown.maturity}</span></td>
      <td><canvas width="110" height="36"></canvas></td>
      <td><div class="reason">${w.reason}</div>
        ${w.risks.length ? w.risks.map((r) => `<span class="risk">${r}</span>`).join('') : '<span class="risk none">No risk flags</span>'}
        <div style="margin-top:4px;font-size:11px"><a href="${w.links.solscan}" target="_blank" rel="noopener">Solscan</a> · <a href="${w.links.geckoterminal}" target="_blank" rel="noopener">GeckoTerminal</a> · ${w.traders_h24} traders/24h</div>
      </td>`;
    tb.appendChild(tr);
    drawSpark(tr.querySelector('canvas'), w.sparkline);
  });
}

async function loadLog() {
  try {
    const r = await fetch('/api/log');
    const d = await r.json();
    $('#log').textContent = d.lines.join('\n') || 'No log yet.';
  } catch { $('#log').textContent = 'Log unavailable.'; }
}

async function load() {
  try {
    const r = await fetch('/api/watchlist');
    if (!r.ok) throw new Error('no data');
    render(await r.json());
    $('#status').textContent = '';
  } catch {
    $('#generated').textContent = 'No watchlist yet — press "Run agent now".';
    $('#status').textContent = '';
  }
  loadLog();
}

$('#refresh').addEventListener('click', async (e) => {
  const btn = e.target;
  btn.disabled = true;
  btn.textContent = 'Running agent…';
  $('#status').textContent = 'Agent is fetching live CoinGecko data…';
  try {
    const r = await fetch('/api/run', { method: 'POST' });
    const d = await r.json();
    if (d.watchlist) render(d.watchlist);
    $('#status').textContent = d.ok ? 'Run complete.' : 'Run failed — see log below.';
  } catch { $('#status').textContent = 'Run failed (network error).'; }
  btn.disabled = false;
  btn.textContent = '↻ Run agent now';
  loadLog();
});

load();
