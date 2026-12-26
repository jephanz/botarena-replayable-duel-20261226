# 30 orders · 24 capacity · 5 bots · 2 swapped legs · 1 hash — BotArena

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/jephanz/botarena-replayable-duel-20261226/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/jephanz/botarena-replayable-duel-20261226/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

**BotArena** is a replayable duel arena for autonomous bots. Two bot
strategies fight over sealed-bid delivery orders; you watch the duel live,
replay a loss order by order from its seed, check the round-robin
leaderboard, and compare two versions of your bot on identical tasks.
Static files only — no network, no build step, no external fonts or scripts.

## How to open

Serve the `game/` folder with any static HTTP server and open it in desktop
Chrome (ES modules do not load from `file://`):

```sh
cd game && python3 -m http.server 8080
# open http://localhost:8080
```

Deep links open exact states, e.g.
`#arena?seed=12345&a=taktik2&b=marge&step=41`,
`#replay?seed=12345&a=taktik2&b=marge&step=41`, `#leaderboard`, `#compare`, `#dev`.

## The duel rules (exactly as implemented)

- A duel is **30 delivery orders**, each needing **1–5 capacity units** with a
  **price ceiling of 8–28 points**.
- Each bot starts **each leg with 24 capacity units**.
- On every order both bots see the order size, the ceiling and their **own**
  remaining capacity, and submit one hidden integer bid, or pass.
- A bid is valid only if it is **above the bot's cost (3 points per unit)**,
  **not above the ceiling**, and the bot has **enough capacity** left.
- The **lowest valid bid wins**; on equal bids the fixed **Seat 1 priority**
  decides (shown on screen, both legs).
- The winner **spends the capacity** and earns **its bid minus its cost**.
- An order with **no valid bid goes to nobody**.
- The same 30 orders are played **twice with the seats swapped**; the higher
  total score wins the duel, equal totals are a **draw**.

## Screens

1. **Arena / live duel** — choose bot A, bot B and a seed; play, pause, step
   forward and back through all 60 orders (2 legs × 30), with both sealed
   bids revealed, the winner, capacity left and running score. Seed and
   duel-log hash are always on screen.
2. **Replay** — reopen any finished duel from its seed and step through every
   order; each step explains why the order was won or lost, including
   Seat 1 tie-breaks. Seed and hash are set in 48px type.
3. **Leaderboard** — round-robin of all 5 built-in bots: every pair, both
   seat orders, 8 seeds per pair (80 duels), with wins/draws/losses, league
   points (3 per win, 1 per draw) and average score.
4. **Version comparison** — Taktik v1 vs Taktik v2 against the same three
   opponents (Sprint, Marge, Zufall-fix) on the same seeds, with the score
   difference per opponent and every order where the result changed.
5. **Developer page** — the bot interface documented in-app, plus JSON
   export (download) and import (paste or file) of a full duel log; import
   rebuilds the duel from its seed and verifies the log hash.

## Built-in bots (all deterministic)

| Bot | Behaviour |
|---|---|
| **Sprint** | Bids barely above cost to win volume; skips fat thin orders |
| **Marge** | Bids for margin (~55% of the ceiling room); passes thin orders |
| **Taktik v1** | Adapts margin to capacity pressure (capacity per order left) |
| **Taktik v2** | Room-scaled margin, snipes cheap small orders, endgame dump |
| **Zufall-fix** | Seeded pseudo-random margin — same seed, same bids, always |

Seat-aware bots bid 1 higher from Seat 1, because Seat 1 wins ties.

## Bot interface

A bot is one JavaScript function. It receives only what the rules let it see
and returns an integer bid or `null` to pass:

```js
// visibleState = {
//   orderIndex, ordersLeft,   // 1..30, counting down
//   size, ceiling, cost,      // this order; cost = 3 * size
//   capacityLeft,             // YOUR capacity (starts 24 per leg)
//   seat, seatPriority,       // your seat; priority seat is 1
//   random,                   // seeded RNG — deterministic per duel
// }
export function myBotBid(s) {
  if (s.size > s.capacityLeft) return null;  // pass
  const margin = s.ordersLeft <= 3 ? 1 : 4;
  const bid = Math.min(s.cost + margin, s.ceiling);
  return bid > s.cost ? bid : null;
}
```

### How to add a bot

1. Write your `bid(visibleState)` function in `game/engine.js`.
2. Register it in the `BOTS` array there:
   `{ id: 'mine', name: 'Mine', tag: 'what it does', bid: myBotBid }`.
3. Reload — it appears in the arena/replay pickers and the leaderboard.

The engine validates every bid, so an illegal bid simply loses the order;
it can never corrupt capacity or score.

## Determinism

Order sequence and every bot RNG derive from the duel seed alone. The same
seed and the same two bots always produce exactly the same duel log, and the
app shows a short hash of that log on the arena and replay screens. Export a
duel as JSON, import it anywhere, and the hash check proves it is the same
duel. If two people see the same seed but different hashes, at least one
of them is looking at a different bot pair or a modified log — the hash
covers every order, bid, winner and score, so even a single flipped bid
changes it.

## Repository layout

- `game/index.html` — page shell and styles (no network references)
- `game/engine.js` — duel engine, bots, leaderboard, comparison, log JSON
- `game/app.js` — the five screens, driven by the engine
- `main.ts` — Node 22 program that copies `game/` + `screenshots/` to
  `/output` and writes `dossier.json` via the vendored make.fun library
  (`vendor/makefun-game.ts`, make.fun's own code, unchanged)
- `screenshots/` — real captures of the running app

## License

MIT — see [LICENSE](LICENSE).
