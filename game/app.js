// BotArena screens: arena live duel, replay, leaderboard, version
// comparison, developer page. Every number comes from engine.js runDuel /
// roundRobinLeaderboard / compareBotVersions — nothing is hard-coded.
import {
  BOTS, botById, runDuel, explainOrder, roundRobinLeaderboard,
  compareBotVersions, exportDuelLogJson, importDuelLogJson, START_CAPACITY,
} from './engine.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Deep links, e.g. #arena?seed=12345&a=taktik2&b=sprint&step=41
function parseHash() {
  const raw = location.hash.replace(/^#/, '');
  const [screen, query] = raw.split('?');
  return { screen: screen || 'arena', params: new URLSearchParams(query || '') };
}
const link = parseHash();
const intParam = (name, fallback) => {
  const v = parseInt(link.params.get(name), 10);
  return Number.isInteger(v) ? v : fallback;
};

const arena = {
  a: link.params.get('a') || 'taktik2',
  b: link.params.get('b') || 'marge',
  seed: intParam('seed', 12345),
  step: Math.min(60, Math.max(0, intParam('step', 0))),
  playing: false, timer: null, duel: null,
};
const replay = {
  a: link.params.get('a') || 'taktik2',
  b: link.params.get('b') || 'marge',
  seed: intParam('seed', 12345),
  step: Math.min(60, Math.max(0, intParam('step', 60))),
  duel: null,
};
arena.duel = runDuel(arena.seed, botById(arena.a), botById(arena.b));
replay.duel = runDuel(replay.seed, botById(replay.a), botById(replay.b));

function botOptions(selected) {
  return BOTS.map((b) =>
    `<option value="${b.id}"${b.id === selected ? ' selected' : ''}>${b.name}</option>`).join('');
}
function flatRows(duel) { return duel.legs.flatMap((leg) => leg.rows); }
function winnerBotId(row) {
  return row.winnerSeat === 0 ? null : row.winnerSeat === 1 ? row.seat1Bot : row.seat2Bot;
}
// Running totals + capacities after `step` revealed orders (0..60).
function stateAt(duel, step) {
  const rows = flatRows(duel);
  let totalA = 0, totalB = 0, wonA = 0, wonB = 0;
  for (let i = 0; i < step; i++) {
    const w = winnerBotId(rows[i]);
    if (w === duel.botA) { totalA += rows[i].profit; wonA++; }
    if (w === duel.botB) { totalB += rows[i].profit; wonB++; }
  }
  const leg = step <= 30 ? 1 : 2;
  const inLeg = step === 0 ? 0 : ((step - 1) % 30) + 1;
  let capA = START_CAPACITY, capB = START_CAPACITY;
  if (inLeg > 0) {
    const r = duel.legs[leg - 1].rows[inLeg - 1];
    capA = leg === 1 ? r.capacitySeat1 : r.capacitySeat2;
    capB = leg === 1 ? r.capacitySeat2 : r.capacitySeat1;
  }
  return { rows, totalA, totalB, wonA, wonB, leg, inLeg, capA, capB, current: step > 0 ? rows[step - 1] : null };
}
function bidText(row, botId) {
  if (!row) return '—';
  const seat1 = row.seat1Bot === botId;
  const bid = seat1 ? row.bidSeat1 : row.bidSeat2;
  const valid = seat1 ? row.validSeat1 : row.validSeat2;
  if (bid === null) return 'PASS';
  return valid ? String(bid) : `${bid} ✗`;
}
function chipsHtml(duel, step) {
  return duel.legs.map((leg, li) => {
    const chips = leg.rows.map((r, i) => {
      const idx = li * 30 + i;
      let cls = 'chip';
      if (idx < step) {
        const w = winnerBotId(r);
        cls += w === duel.botA ? ' wa' : w === duel.botB ? ' wb' : ' wn';
      }
      if (idx === step - 1) cls += ' cur';
      return `<div class="${cls}" title="Leg ${li + 1} order ${i + 1}">${i + 1}</div>`;
    }).join('');
    return `<div class="leglab">LEG ${li + 1} — Seat 1 (tie priority): <b>${botById(leg.seat1Bot).name}</b>
      · Seat 2: <b>${botById(leg.seat2Bot).name}</b> · leg score ${leg.score[0]} : ${leg.score[1]}</div>
      <div class="chips">${chips}</div>`;
  }).join('');
}
function botCardHtml(duel, botId, total, won, cap, seat, row, accent) {
  const bot = botById(botId);
  const isWinner = row && winnerBotId(row) === botId;
  return `<div class="card botcard${isWinner ? ' winnerglow' : ''}">
    <div class="name" style="color:${accent}">${bot.name}</div>
    <div class="tag">${bot.tag}</div>
    <span class="seat ${seat === 1 ? 's1' : 's2'}">SEAT ${seat}${seat === 1 ? ' · TIE PRIORITY ★' : ''}</span>
    <div class="score">${total}</div><div class="scorelab">RUNNING SCORE · ${won} ORDERS WON</div>
    <div class="capbar"><div class="capfill" style="width:${(cap / START_CAPACITY) * 100}%"></div></div>
    <div class="capnum">capacity ${cap} / ${START_CAPACITY}</div>
    <div class="bidbox"><div class="bid">${bidText(row, botId)}</div>
    <div class="bidlab">SEALED BID THIS ORDER${isWinner ? ' · WINNER +' + row.profit : ''}</div></div>
  </div>`;
}

// ---------- Screen 1: arena live duel ----------
function renderArena() {
  const d = arena.duel, s = stateAt(d, arena.step);
  const row = s.current;
  const next = arena.step < 60 ? s.rows[arena.step] : null;
  const seatA = s.leg === 1 ? 1 : 2;
  const done = arena.step === 60;
  const verdict = done
    ? (d.winner === 'draw' ? `DRAW ${d.totalA} : ${d.totalB}` : `${botById(d.winner).name} WINS THE DUEL ${d.totalA} : ${d.totalB}`)
    : row ? (winnerBotId(row) ? `${botById(winnerBotId(row)).name} takes order ${row.order} (+${row.profit})` : `Order ${row.order}: nobody — no valid bid`)
    : 'Press play or step →';
  $('screen-arena').innerHTML = `
    <div class="controls">
      <label>Bot A<select id="arena-a">${botOptions(arena.a)}</select></label>
      <label>Bot B<select id="arena-b">${botOptions(arena.b)}</select></label>
      <label>Seed<input id="arena-seed-in" type="number" value="${arena.seed}" style="width:130px"></label>
      <button class="act" id="arena-new">New duel</button>
      <button class="ghost" id="arena-back" ${arena.step === 0 ? 'disabled' : ''}>⏮ Step back</button>
      <button class="act" id="arena-play">${arena.playing ? '⏸ Pause' : '▶ Play'}</button>
      <button class="ghost" id="arena-fwd" ${done ? 'disabled' : ''}>Step forward ⏭</button>
      <span style="font-size:17px;font-weight:700">Order ${Math.min(arena.step, 60)} / 60
        <span style="color:var(--dim)">(leg ${s.leg} of 2, seats ${s.leg === 1 ? 'as chosen' : 'SWAPPED'})</span></span>
    </div>
    <div class="seedhash"><span class="lab">SEED</span><span class="val" id="arena-seed">${d.seed}</span>
      <span class="lab">DUEL-LOG HASH</span><span class="val" id="arena-hash">${d.hash}</span>
      <span class="lab">SAME SEED + BOTS = SAME LOG, ALWAYS</span></div>
    <div class="vs">
      ${botCardHtml(d, d.botA, s.totalA, s.wonA, s.capA, seatA, row, 'var(--amber)')}
      <div class="card ordercard">
        <div class="ono">${row ? `LEG ${row.leg} · ORDER ${row.order} OF 30` : 'READY'}</div>
        <div class="big">${row ? `size ${row.size} · ceiling ${row.ceiling}` : next ? `size ${next.size} · ceiling ${next.ceiling}` : ''}</div>
        <div class="meta">cost <b>${row ? row.cost : next.cost}</b> (3 × size) · valid bid: integer
          <b>&gt; cost</b> and <b>≤ ceiling</b><br>lowest valid bid wins · tie → <b>Seat 1 ★</b><br>
          ${next && row ? `next order: size ${next.size}, ceiling ${next.ceiling}` : '&nbsp;'}</div>
        <div class="verdict">${verdict}</div>
      </div>
      ${botCardHtml(d, d.botB, s.totalB, s.wonB, s.capB, 3 - seatA, row, 'var(--teal)')}
    </div>
    <div class="explain">${row ? esc(explainOrder(row)) : 'Both bots bid in secret; bids are revealed together. Capacity resets to 24 and seats swap for leg 2.'}</div>
    ${chipsHtml(d, arena.step)}`;
  $('arena-new').onclick = () => {
    arena.a = $('arena-a').value; arena.b = $('arena-b').value;
    arena.seed = parseInt($('arena-seed-in').value, 10) || 0;
    arena.duel = runDuel(arena.seed, botById(arena.a), botById(arena.b));
    arena.step = 0; stopArena(); renderArena(); renderDev();
  };
  $('arena-fwd').onclick = () => { arena.step = Math.min(60, arena.step + 1); renderArena(); };
  $('arena-back').onclick = () => { arena.step = Math.max(0, arena.step - 1); renderArena(); };
  $('arena-play').onclick = () => (arena.playing ? stopArena() : startArena(), renderArena());
}
function startArena() {
  if (arena.step >= 60) arena.step = 0;
  arena.playing = true;
  arena.timer = setInterval(() => {
    arena.step++;
    if (arena.step >= 60) stopArena();
    renderArena();
  }, 650);
}
function stopArena() { arena.playing = false; clearInterval(arena.timer); }

// ---------- Screen 2: replay ----------
function renderReplay() {
  const d = replay.duel, s = stateAt(d, replay.step), row = s.current;
  const logRows = s.rows.map((r, i) => {
    const w = winnerBotId(r);
    return `<tr class="${i === replay.step - 1 ? 'hl' : ''}">
      <td>L${r.leg} #${r.order}</td><td>${r.size}</td><td>${r.ceiling}</td><td>${r.cost}</td>
      <td>${botById(r.seat1Bot).name}: ${r.bidSeat1 === null ? 'pass' : r.bidSeat1}${r.bidSeat1 !== null && !r.validSeat1 ? ' ✗' : ''}</td>
      <td>${botById(r.seat2Bot).name}: ${r.bidSeat2 === null ? 'pass' : r.bidSeat2}${r.bidSeat2 !== null && !r.validSeat2 ? ' ✗' : ''}</td>
      <td><b>${w ? botById(w).name : 'nobody'}</b></td><td>${r.profit ? '+' + r.profit : '—'}</td>
      <td>${r.capacitySeat1} / ${r.capacitySeat2}</td><td>${r.scoreSeat1} : ${r.scoreSeat2}</td></tr>`;
  }).join('');
  $('screen-replay').innerHTML = `
    <div class="controls">
      <label>Bot A<select id="replay-a">${botOptions(replay.a)}</select></label>
      <label>Bot B<select id="replay-b">${botOptions(replay.b)}</select></label>
      <label>Open duel from seed<input id="replay-seed-in" type="number" value="${replay.seed}" style="width:130px"></label>
      <button class="act" id="replay-open">Open replay</button>
      <button class="ghost" id="replay-back" ${replay.step === 0 ? 'disabled' : ''}>⏮ Back</button>
      <button class="ghost" id="replay-fwd" ${replay.step === 60 ? 'disabled' : ''}>Forward ⏭</button>
      <input type="range" id="replay-slider" min="0" max="60" value="${replay.step}">
      <span style="font-size:17px;font-weight:700">Order ${replay.step} / 60</span>
    </div>
    <div class="seedhash big"><span class="lab">SEED</span><span class="val" id="replay-seed">${d.seed}</span>
      <span class="lab">DUEL-LOG HASH</span><span class="val" id="replay-hash">${d.hash}</span>
      <span class="lab">FINAL ${d.totalA} : ${d.totalB} — ${d.winner === 'draw' ? 'DRAW' : botById(d.winner).name + ' WINS'}</span></div>
    <div class="explain" style="font-size:19px">${row ? esc(explainOrder(row))
      : 'Step forward to walk the duel order by order. Reopening this seed always rebuilds the identical log — check the hash.'}</div>
    <div class="scroll" style="max-height:330px"><table>
      <tr><th>Order</th><th>Size</th><th>Ceiling</th><th>Cost</th><th>Seat 1 ★ bid</th><th>Seat 2 bid</th>
      <th>Winner</th><th>Profit</th><th>Capacity S1/S2</th><th>Leg score</th></tr>${logRows}</table></div>`;
  $('replay-open').onclick = () => {
    replay.a = $('replay-a').value; replay.b = $('replay-b').value;
    replay.seed = parseInt($('replay-seed-in').value, 10) || 0;
    replay.duel = runDuel(replay.seed, botById(replay.a), botById(replay.b));
    replay.step = 0; renderReplay();
  };
  $('replay-fwd').onclick = () => { replay.step = Math.min(60, replay.step + 1); renderReplay(); scrollReplay(); };
  $('replay-back').onclick = () => { replay.step = Math.max(0, replay.step - 1); renderReplay(); scrollReplay(); };
  $('replay-slider').oninput = (e) => { replay.step = parseInt(e.target.value, 10); renderReplay(); scrollReplay(); };
  scrollReplay();
}
function scrollReplay() {
  const hl = document.querySelector('#screen-replay tr.hl');
  const box = document.querySelector('#screen-replay .scroll');
  if (hl && box) box.scrollTop = Math.max(0, (replay.step - 6) * 29);
}

// ---------- Screen 3: leaderboard ----------
function renderLeaderboard() {
  const { rows, duels, seeds } = roundRobinLeaderboard();
  $('screen-leaderboard').innerHTML = `
    <div class="statcards">
      <div class="card stat"><div class="n">${BOTS.length}</div><div class="l">BUILT-IN BOTS</div></div>
      <div class="card stat"><div class="n">${duels}</div><div class="l">DUELS PLAYED</div></div>
      <div class="card stat"><div class="n">${seeds.length}</div><div class="l">SEEDS PER PAIR, BOTH SEAT ORDERS</div></div>
      <div class="card stat"><div class="n">3 / 1</div><div class="l">LEAGUE POINTS WIN / DRAW</div></div>
    </div>
    <div class="card"><table>
      <tr><th>#</th><th style="text-align:left">Bot</th><th>Played</th><th>Wins</th><th>Draws</th>
      <th>Losses</th><th>League pts</th><th>Avg score / duel</th><th>Orders won</th></tr>
      ${rows.map((r, i) => `<tr><td>${i + 1}</td>
        <td class="botname">${r.bot.name} <span style="color:var(--dim);font-size:13px;font-weight:600">${r.bot.tag}</span></td>
        <td>${r.played}</td><td>${r.wins}</td><td>${r.draws}</td><td>${r.losses}</td>
        <td class="pts">${r.points}</td><td>${r.avgScore.toFixed(1)}</td><td>${r.ordersWon}</td></tr>`).join('')}
    </table></div>
    <p class="rules">Round-robin: every pair duels on seeds ${seeds.join(', ')} — seat order alternates per seed,
      and inside each duel the 30 orders are played twice with seats swapped and capacity reset to 24.
      Deterministic: this table is identical on every load.</p>`;
}

// ---------- Screen 4: version comparison ----------
function renderCompare() {
  const opponents = [botById('sprint'), botById('marge'), botById('zufall')];
  const c = compareBotVersions(botById('taktik1'), botById('taktik2'), opponents);
  const diff = c.totalY - c.totalX;
  const changed = c.changedOrders.slice(0, 60).map((o) => `<tr>
    <td>vs ${o.opponent}</td><td>${o.seed}</td><td>L${o.leg} #${o.order}</td>
    <td>${o.size}</td><td>${o.ceiling}</td>
    <td>${o.bidX === null ? 'pass' : o.bidX} ${o.wonX ? '✓ +' + o.profitX : '✗'}</td>
    <td>${o.bidY === null ? 'pass' : o.bidY} ${o.wonY ? '✓ +' + o.profitY : '✗'}</td>
    <td class="${o.profitY - o.profitX > 0 ? 'pos' : o.profitY - o.profitX < 0 ? 'neg' : ''}">${o.profitY - o.profitX > 0 ? '+' : ''}${o.profitY - o.profitX}</td></tr>`).join('');
  $('screen-compare').innerHTML = `
    <div class="statcards">
      <div class="card stat"><div class="n" style="color:var(--dim)">${c.totalX}</div>
        <div class="l">TAKTIK V1 TOTAL · ${c.winsX}W ${c.drawsX}D</div></div>
      <div class="card stat"><div class="n" style="color:var(--amber)">${c.totalY}</div>
        <div class="l">TAKTIK V2 TOTAL · ${c.winsY}W ${c.drawsY}D</div></div>
      <div class="card stat"><div class="n ${diff >= 0 ? 'pos' : 'neg'}">${diff >= 0 ? '+' : ''}${diff}</div>
        <div class="l">V2 − V1, SAME OPPONENTS + SEEDS</div></div>
      <div class="card stat"><div class="n">${c.changedOrders.length}</div>
        <div class="l">ORDERS WHERE THE RESULT CHANGED</div></div>
    </div>
    <div class="card" style="margin-bottom:14px"><table>
      <tr><th style="text-align:left">Opponent (seeds ${c.seeds.join(', ')})</th>
      <th>Taktik v1 score</th><th>Taktik v2 score</th><th>Difference</th></tr>
      ${c.perOpponent.map((p) => `<tr><td class="botname">${p.opponent.name}</td>
        <td>${p.scoreX}</td><td>${p.scoreY}</td>
        <td class="${p.diff >= 0 ? 'pos' : 'neg'}">${p.diff >= 0 ? '+' : ''}${p.diff}</td></tr>`).join('')}
    </table></div>
    <div class="scroll" style="max-height:212px"><table>
      <tr><th style="text-align:left">Changed order</th><th>Seed</th><th>Leg/Order</th><th>Size</th>
      <th>Ceiling</th><th>v1 bid → result</th><th>v2 bid → result</th><th>Δ profit</th></tr>${changed}</table></div>
    <div class="devstrip"><b>Developer:</b> a bot is <code>bid(visibleState) → integer | null</code> —
      see screen 5 for the interface, a copy-paste bot template, and JSON export / import of the full duel log.</div>`;
}

// ---------- Screen 5: developer page ----------
function renderDev() {
  const d = arena.duel;
  $('screen-dev').innerHTML = `
    <div class="row">
      <div class="card" style="flex:1;min-width:420px">
        <h2 style="margin:0 0 8px">Bot interface</h2>
        <p class="rules">A bot is one JavaScript function. It receives only what the rules let it see —
          the order and its <b>own</b> remaining capacity — and returns an integer bid or <b>null</b> to pass.
          The engine validates every bid (integer, &gt; cost, ≤ ceiling, enough capacity);
          lowest valid bid wins, tie → fixed <b>Seat 1 priority</b>.</p>
        <pre>// visibleState = {
//   orderIndex, ordersLeft,   // 1..30, counting down
//   size, ceiling, cost,      // this order; cost = 3 * size
//   capacityLeft,             // YOUR capacity (starts 24/leg)
//   seat, seatPriority,       // your seat; priority seat = 1
//   random,                   // seeded RNG, deterministic
// }
export function myBotBid(s) {
  if (s.size &gt; s.capacityLeft) return null;  // pass
  const margin = s.ordersLeft &lt;= 3 ? 1 : 4;
  const bid = Math.min(s.cost + margin, s.ceiling);
  return bid &gt; s.cost ? bid : null;
}
// Register it in BOTS in engine.js:
// { id:'mine', name:'Mine', tag:'…', bid: myBotBid }</pre>
        <p class="rules">Built-ins: ${BOTS.map((b) => `<b>${b.name}</b> (${b.tag})`).join(' · ')}.
          Determinism: order sequence and every bot RNG derive from the duel seed alone.</p>
      </div>
      <div class="card" style="flex:1;min-width:420px">
        <h2 style="margin:0 0 8px">Duel log JSON — export / import</h2>
        <p class="rules">Current arena duel: seed <b>${d.seed}</b>, ${botById(d.botA).name} vs
          ${botById(d.botB).name}, hash <b>${d.hash}</b>, final ${d.totalA} : ${d.totalB}.</p>
        <textarea id="dev-json" spellcheck="false">${esc(exportDuelLogJson(d))}</textarea>
        <div class="row" style="margin-top:10px">
          <button class="act" id="dev-download">Download JSON</button>
          <button class="ghost" id="dev-import">Import &amp; verify hash</button>
          <label style="flex-direction:row;align-items:center;gap:8px">or file
            <input type="file" id="dev-file" accept=".json,application/json"></label>
        </div>
        <div class="msg" id="dev-msg"></div>
      </div>
    </div>`;
  $('dev-download').onclick = () => {
    const blob = new Blob([$('dev-json').value], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `botarena-duel-seed${d.seed}-${d.hash}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const doImport = (text) => {
    try {
      const { data, rebuilt, hashMatches } = importDuelLogJson(text);
      replay.a = data.botA; replay.b = data.botB; replay.seed = data.seed;
      replay.duel = rebuilt; replay.step = 60; renderReplay();
      $('dev-msg').innerHTML = hashMatches
        ? `<span class="pos">✓ Imported.</span> Rebuilt from seed ${data.seed}: hash ${rebuilt.hash} matches,
           final ${rebuilt.totalA} : ${rebuilt.totalB}. Loaded into Replay (screen 2).`
        : `<span class="neg">✗ Hash mismatch:</span> file says ${esc(data.hash)}, seed rebuilds ${rebuilt.hash}.`;
    } catch (err) {
      $('dev-msg').innerHTML = `<span class="neg">✗ Import failed:</span> ${esc(err.message)}`;
    }
  };
  $('dev-import').onclick = () => doImport($('dev-json').value);
  $('dev-file').onchange = (e) => {
    const f = e.target.files[0];
    if (f) f.text().then(doImport);
  };
}

// ---------- tabs ----------
function showScreen(name) {
  document.querySelectorAll('#tabs button').forEach((b) =>
    b.classList.toggle('on', b.dataset.screen === name));
  document.querySelectorAll('.screen').forEach((s) =>
    s.classList.toggle('on', s.id === `screen-${name}`));
}
document.querySelectorAll('#tabs button').forEach((b) =>
  b.addEventListener('click', () => { showScreen(b.dataset.screen); if (b.dataset.screen === 'replay') scrollReplay(); }));

renderArena();
renderReplay();
renderLeaderboard();
renderCompare();
renderDev();
if (['arena', 'replay', 'leaderboard', 'compare', 'dev'].includes(link.screen)) showScreen(link.screen);
scrollReplay();
