// BotArena duel engine: sealed-bid delivery orders, fully deterministic.
// A bot is a function bid(visibleState) -> integer bid | null (pass).
// visibleState = { orderIndex, ordersLeft, size, ceiling, cost,
//                  capacityLeft, seat, seatPriority, random }
// A bot sees only the order and its OWN remaining capacity, per the rules.

export const ORDERS_PER_LEG = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const SEAT_PRIORITY = 1; // fixed: Seat 1 wins every tied bid, both legs

export function seededRng(seed) {
  let a = (seed >>> 0) || 1;
  return function nextRandom() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateOrders(seed) {
  const rand = seededRng(seed * 2654435761 + 97);
  const orders = [];
  for (let i = 0; i < ORDERS_PER_LEG; i++) {
    orders.push({
      index: i + 1,
      size: 1 + Math.floor(rand() * 5),        // 1..5 capacity units
      ceiling: 8 + Math.floor(rand() * 21),    // 8..28 points
    });
  }
  return orders;
}

function clampBid(want, s) {
  if (s.size > s.capacityLeft) return null;              // not enough capacity
  const bid = Math.min(Math.floor(want), s.ceiling);     // never above ceiling
  return bid > s.cost ? bid : null;                      // must beat own cost
}

// Sprint: bids barely above cost to win volume, skips fat low-ceiling orders.
export function sprintBotBid(s) {
  if (s.size >= 4 && s.ceiling - s.cost < 4) return null;
  return clampBid(s.cost + 1 + (s.size >= 3 ? 1 : 0), s);
}

// Marge: bids for margin, only plays when the ceiling leaves real profit.
export function margeBotBid(s) {
  const room = s.ceiling - s.cost;
  if (room < 5) return null;
  const tieBonus = s.seat === s.seatPriority ? 1 : 0; // Seat 1 wins ties: bid 1 higher
  return clampBid(s.cost + Math.max(3, Math.round(room * 0.55)) + tieBonus, s);
}

// Taktik v1: adapts margin to capacity pressure (capacity per order left).
export function taktikV1BotBid(s) {
  const pressure = s.capacityLeft / Math.max(1, s.ordersLeft);
  const margin = pressure > 1.2 ? 2 : pressure > 0.7 ? 4 : 7;
  if (s.ordersLeft <= 3 && s.capacityLeft >= s.size) return clampBid(s.cost + 1, s);
  const tieBonus = s.seat === s.seatPriority ? 1 : 0;
  return clampBid(s.cost + margin + tieBonus, s);
}

// Taktik v2: margin scaled to the ceiling room, snipes cheap small orders,
// dumps remaining capacity in the endgame instead of leaving it unspent.
export function taktikV2BotBid(s) {
  const room = s.ceiling - s.cost;
  if (room < 4 && s.ordersLeft > 3) return null;   // thin order: keep capacity
  let margin = Math.max(3, Math.round(room * 0.6));
  if (s.size <= 2) margin = Math.min(margin, 4);   // small orders: win them cheap
  if (s.ordersLeft <= 3) margin = 1;               // spend it or lose it
  if (s.seat === s.seatPriority) margin += 1;      // Seat 1 wins ties, bid 1 higher
  return clampBid(s.cost + margin, s);
}

// Zufall-fix: seeded pseudo-random margin, same seed -> same bids, always.
export function zufallFixBotBid(s) {
  if (s.ceiling - s.cost <= 0) return null;
  if (s.random() < 0.12) return null;
  return clampBid(s.cost + 1 + Math.floor(s.random() * Math.max(1, s.ceiling - s.cost)), s);
}

export const BOTS = [
  { id: 'sprint', name: 'Sprint', tag: 'low bids, wins volume', bid: sprintBotBid },
  { id: 'marge', name: 'Marge', tag: 'bids for margin', bid: margeBotBid },
  { id: 'taktik1', name: 'Taktik v1', tag: 'adapts to capacity pressure', bid: taktikV1BotBid },
  { id: 'taktik2', name: 'Taktik v2', tag: 'room-scaled margin + endgame dump', bid: taktikV2BotBid },
  { id: 'zufall', name: 'Zufall-fix', tag: 'seeded pseudo-random', bid: zufallFixBotBid },
];
export const botById = (id) => BOTS.find((b) => b.id === id) || BOTS[0];

export function isValidBid(bid, order, capacityLeft) {
  return Number.isInteger(bid)
    && bid > COST_PER_UNIT * order.size   // strictly above cost
    && bid <= order.ceiling               // not above the ceiling
    && order.size <= capacityLeft;        // enough capacity left
}

// One leg: seat1Bot sits in Seat 1 (tie priority), seat2Bot in Seat 2.
// Both start the leg again with 24 capacity.
export function runLeg(seed, orders, seat1Bot, seat2Bot, legNumber) {
  const bots = [seat1Bot, seat2Bot];
  const capacity = [START_CAPACITY, START_CAPACITY];
  const score = [0, 0];
  const rngs = bots.map((b, seat) =>
    seededRng(seed * 40503 + legNumber * 7919 + seat * 104729 + b.id.length * 31 + b.id.charCodeAt(0)));
  const rows = orders.map((order, i) => {
    const cost = COST_PER_UNIT * order.size;
    const bids = bots.map((bot, seat) => {
      const raw = bot.bid({
        orderIndex: i + 1, ordersLeft: ORDERS_PER_LEG - i,
        size: order.size, ceiling: order.ceiling, cost,
        capacityLeft: capacity[seat], seat: seat + 1,
        seatPriority: SEAT_PRIORITY, random: rngs[seat],
      });
      return raw === null || raw === undefined ? null : raw;
    });
    const valid = bids.map((bid, seat) => isValidBid(bid, order, capacity[seat]));
    let winnerSeat = 0; // 0 = nobody, 1 = Seat 1, 2 = Seat 2
    if (valid[0] && valid[1]) winnerSeat = bids[0] <= bids[1] ? 1 : 2; // tie -> Seat 1
    else if (valid[0]) winnerSeat = 1;
    else if (valid[1]) winnerSeat = 2;
    let profit = 0;
    if (winnerSeat > 0) {
      const w = winnerSeat - 1;
      profit = bids[w] - cost;
      capacity[w] -= order.size;
      score[w] += profit;
    }
    return {
      leg: legNumber, order: order.index, size: order.size, ceiling: order.ceiling, cost,
      seat1Bot: seat1Bot.id, seat2Bot: seat2Bot.id,
      bidSeat1: bids[0], bidSeat2: bids[1], validSeat1: valid[0], validSeat2: valid[1],
      winnerSeat, profit,
      capacitySeat1: capacity[0], capacitySeat2: capacity[1],
      scoreSeat1: score[0], scoreSeat2: score[1],
    };
  });
  return { leg: legNumber, seat1Bot: seat1Bot.id, seat2Bot: seat2Bot.id, rows, score, capacityLeft: capacity };
}

// A duel: the same 30 orders twice, seats swapped, capacity reset to 24.
export function runDuel(seed, botA, botB) {
  const orders = generateOrders(seed);
  const leg1 = runLeg(seed, orders, botA, botB, 1);
  const leg2 = runLeg(seed, orders, botB, botA, 2);
  const totalA = leg1.score[0] + leg2.score[1];
  const totalB = leg1.score[1] + leg2.score[0];
  const duel = {
    seed, botA: botA.id, botB: botB.id, orders, legs: [leg1, leg2],
    totalA, totalB,
    winner: totalA > totalB ? botA.id : totalB > totalA ? botB.id : 'draw',
  };
  duel.hash = hashDuelLog(duel);
  return duel;
}

export function canonicalDuelLog(duel) {
  const rows = duel.legs.flatMap((leg) => leg.rows.map((r) =>
    [r.leg, r.order, r.size, r.ceiling, r.bidSeat1, r.bidSeat2, r.winnerSeat, r.profit].join(':')));
  return [duel.seed, duel.botA, duel.botB, ...rows, duel.totalA, duel.totalB].join('|');
}

export function hashDuelLog(duel) {
  const text = canonicalDuelLog(duel);
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return ((h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0')).slice(0, 10);
}

export function explainOrder(row) {
  const n1 = botById(row.seat1Bot).name, n2 = botById(row.seat2Bot).name;
  const show = (bid, valid) => (bid === null ? 'passed' : `bid ${bid}${valid ? '' : ' (invalid)'}`);
  if (row.winnerSeat === 0) {
    const why = row.cost >= row.ceiling
      ? `cost ${row.cost} is not below ceiling ${row.ceiling}, so no valid bid exists`
      : 'neither bid was valid';
    return `Nobody wins order ${row.order}: ${n1} ${show(row.bidSeat1, row.validSeat1)}, ${n2} ${show(row.bidSeat2, row.validSeat2)} — ${why}.`;
  }
  const wName = row.winnerSeat === 1 ? n1 : n2;
  const wBid = row.winnerSeat === 1 ? row.bidSeat1 : row.bidSeat2;
  const lBid = row.winnerSeat === 1 ? row.bidSeat2 : row.bidSeat1;
  const lValid = row.winnerSeat === 1 ? row.validSeat2 : row.validSeat1;
  let why;
  if (lBid === null) why = 'the other bot passed';
  else if (!lValid) why = `the other bid ${lBid} was invalid`;
  else if (lBid === wBid) why = `tied at ${wBid} — fixed Seat 1 priority decides`;
  else why = `${wBid} is the lowest valid bid (other: ${lBid})`;
  return `${wName} wins order ${row.order}: ${why}. Profit ${wBid} − cost ${row.cost} = +${row.profit}, capacity −${row.size}.`;
}

// Round-robin: every pair, both seat orders (A/B swap per seed), 8 seeds a pair.
export function roundRobinLeaderboard(seeds = [101, 202, 303, 404, 505, 606, 707, 808]) {
  const table = new Map(BOTS.map((b) => [b.id, {
    bot: b, played: 0, wins: 0, draws: 0, losses: 0, points: 0, scoreSum: 0, ordersWon: 0,
  }]));
  let duels = 0;
  for (let i = 0; i < BOTS.length; i++) {
    for (let j = i + 1; j < BOTS.length; j++) {
      seeds.forEach((seed, k) => {
        const [a, b] = k % 2 === 0 ? [BOTS[i], BOTS[j]] : [BOTS[j], BOTS[i]];
        const duel = runDuel(seed, a, b);
        duels++;
        const ra = table.get(a.id), rb = table.get(b.id);
        ra.played++; rb.played++;
        ra.scoreSum += duel.totalA; rb.scoreSum += duel.totalB;
        for (const leg of duel.legs) for (const r of leg.rows) {
          if (r.winnerSeat > 0) table.get(r.winnerSeat === 1 ? r.seat1Bot : r.seat2Bot).ordersWon++;
        }
        if (duel.winner === 'draw') { ra.draws++; rb.draws++; ra.points++; rb.points++; }
        else if (duel.winner === a.id) { ra.wins++; rb.losses++; ra.points += 3; }
        else { rb.wins++; ra.losses++; rb.points += 3; }
      });
    }
  }
  const rows = [...table.values()]
    .map((r) => ({ ...r, avgScore: r.scoreSum / r.played }))
    .sort((x, y) => y.points - x.points || y.avgScore - x.avgScore);
  return { rows, duels, seeds };
}

// Version comparison: X and Y vs the same opponents on the same seeds,
// plus every order whose outcome for the compared bot changed.
export function compareBotVersions(botX, botY, opponents, seeds = [11, 22, 33, 44, 55, 66]) {
  const perOpponent = [];
  const changedOrders = [];
  let totalX = 0, totalY = 0, winsX = 0, winsY = 0, drawsX = 0, drawsY = 0;
  for (const opp of opponents) {
    let scoreX = 0, scoreY = 0;
    for (const seed of seeds) {
      const dx = runDuel(seed, botX, opp);
      const dy = runDuel(seed, botY, opp);
      scoreX += dx.totalA; scoreY += dy.totalA;
      if (dx.winner === botX.id) winsX++; else if (dx.winner === 'draw') drawsX++;
      if (dy.winner === botY.id) winsY++; else if (dy.winner === 'draw') drawsY++;
      for (let leg = 0; leg < 2; leg++) {
        for (let o = 0; o < ORDERS_PER_LEG; o++) {
          const rx = dx.legs[leg].rows[o], ry = dy.legs[leg].rows[o];
          const wonX = (leg === 0 && rx.winnerSeat === 1) || (leg === 1 && rx.winnerSeat === 2);
          const wonY = (leg === 0 && ry.winnerSeat === 1) || (leg === 1 && ry.winnerSeat === 2);
          const bidX = leg === 0 ? rx.bidSeat1 : rx.bidSeat2;
          const bidY = leg === 0 ? ry.bidSeat1 : ry.bidSeat2;
          if (wonX !== wonY || (wonX && rx.profit !== ry.profit)) {
            changedOrders.push({
              opponent: opp.name, seed, leg: leg + 1, order: o + 1,
              size: rx.size, ceiling: rx.ceiling,
              bidX, bidY, wonX, wonY,
              profitX: wonX ? rx.profit : 0, profitY: wonY ? ry.profit : 0,
            });
          }
        }
      }
    }
    totalX += scoreX; totalY += scoreY;
    perOpponent.push({ opponent: opp, scoreX, scoreY, diff: scoreY - scoreX });
  }
  return { botX, botY, opponents, seeds, perOpponent, changedOrders, totalX, totalY, winsX, winsY, drawsX, drawsY };
}

export function exportDuelLogJson(duel) {
  return JSON.stringify({
    app: 'BotArena', version: 1, seed: duel.seed, botA: duel.botA, botB: duel.botB,
    hash: duel.hash, totalA: duel.totalA, totalB: duel.totalB, winner: duel.winner,
    orders: duel.orders,
    legs: duel.legs.map((leg) => ({ leg: leg.leg, seat1Bot: leg.seat1Bot, seat2Bot: leg.seat2Bot, rows: leg.rows })),
  }, null, 2);
}

export function importDuelLogJson(text) {
  const data = JSON.parse(text);
  if (data.app !== 'BotArena' || !Number.isInteger(data.seed) || !data.botA || !data.botB) {
    throw new Error('Not a BotArena duel log (need app, seed, botA, botB).');
  }
  const rebuilt = runDuel(data.seed, botById(data.botA), botById(data.botB));
  return { data, rebuilt, hashMatches: !data.hash || data.hash === rebuilt.hash };
}
