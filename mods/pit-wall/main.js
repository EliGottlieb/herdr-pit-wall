// Pit Wall: agents as race cars, seen from above.
// props.view "tower" draws the timing tower (sidebar); anything else draws the
// circuit: working agents lap the track, blocked ones wait in pit boxes,
// finished ones line up on the podium, idle ones are parked in the garage.
//
// Cars are round pucks (team colour, ringed in their tyre compound), so they
// look right heading any way and can follow smooth curves without rotating.
// Everything on the circuit is placed absolutely from one set of measurements,
// so moving cars always know exactly where every bay is.

import { View, div, svg, PathBuilder } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, home, props, readTextFile, run, setAgentOrder, settings, theme, window } from "herdr";

const ASSETS = "mods/pit-wall/assets";
const TEAM = ["#ff2d3a", "#ff8a00", "#2dd4bf", "#3b82f6", "#a855f7", "#f472b6", "#22c55e", "#facc15"];
const RANK = { blocked: 0, done: 1, working: 2, idle: 3, unknown: 4 };

// Speed
const LAP_MS = 6500; // one crossing of the track, for a car that has spent nothing
const USD_PER_BASE_SPEED = 25; // every $25 spent adds the starting speed again
const COST_DIR = ".claude/pit-wall-costs"; // written by ~/.claude/pit-wall-cost.js
// Live race simulation: every TICK ms each car on track moves on, reacting to traffic.
const TICK = 80;
const SIM = {
  look: 90, // px ahead a car watches for traffic
  gap: 25, // nose-to-tail spacing when following (a car is 22px)
  lat: 0.045, // px per ms a car can move sideways
  accel: 1 / 900, // recovery acceleration: share of top speed per ms
  brake: 0.003, // px per ms² of hard braking
  exitV: 0.2, // px per ms when turning into a slip road
  merge: [140, 40], // a joining car waits while anything is this far behind / ahead of its merge point
};
// Random race events, one at a time, a random gap apart (only while someone's racing).
const EVENTS = {
  first: [60000, 120000], // ms until the first one
  every: [120000, 240000], // ms between the end of one and the start of the next
  weights: { safety: 2, spin: 3, yellow: 3, rain: 2, debris: 3 },
  safety: { ms: 30000, speed: 0.45 }, // how long it stays out; its pace, as a share of a $0 car's
  yellow: { ms: 10000, slow: 0.7 }, // speed cap in the flagged sector, as a share of a car's own
  rain: { ms: [60000, 90000], fade: 8000, grip: 0.3 }, // grip: speed lost in the slowest corner at full rain
  debris: { marshal: 11000, walk: 1400, hold: 900 }, // ms on track before a marshal runs out; the run; the pick-up
  spin: { ms: 1500 }, // how long a spun car sits before rejoining
};
// Slipstream: a car this close behind another on a straight gets a tow when it pulls out to pass.
const DRS = { range: 45, boost: 1.08, ms: 1500 };
const SC_COLOR = "#f5a524";
const rnd = (lo, hi) => lo + Math.random() * (hi - lo);
const ROAD_SPEED = 0.13; // px per ms on the zone roads (the pit limiter)
const PARK_SPEED = 0.07; // px per ms: parking and pulling out
const TRAIL = [
  { size: 11, opacity: 0.45, delay: 45 },
  { size: 8, opacity: 0.28, delay: 95 },
  { size: 5, opacity: 0.14, delay: 150 },
];

// Circuit geometry (logical px, root coordinates)
const TRACK_H = 56; // the track band, kerbs included
const EDGE = 2;
const KERB_W = 5; // red/white kerbs along both edges
const LANES = [19, 37]; // racing line centres on the entry straight; cars alternate between them
const START_X = 70; // start/finish line
// Chicane, in the middle of the strip, Monza-style: off the straight the track
// drops through a hard right-left (two `turn`-degree arcs of radius R joined by
// `diag`), then the exit straight carries on at the lower level (`flat` is
// the short run after the second corner where cars get back on the power).
// `brake` is only where racing lines set up wide for the entry.
const CHICANE = { R: 30, turn: 80, diag: 16, flat: 40, brake: 60 };
// Car physics, in units of top speed (1) and px. A car's speed anywhere is the
// least of: what its line's curvature allows (v = sqrt(GRIP * radius)), what it
// can brake down from in time, and what it has accelerated up to.
const PHYS = {
  grip: 0.0055, // lateral grip: a 30px radius allows ~0.4 of top speed
  brake: 0.009, // braking: top speed down to 0.4 in ~45px
  accel: 0.0028, // acceleration, fading as speed builds (drag): ~0.4 to 0.9 in ~150px
  span: 4, // samples either side used to measure curvature
};
const RAD = Math.PI / 180;
// How far the hard right-left drops the track (the block's extra depth).
const KINK = 2 * CHICANE.R * (1 - Math.cos(CHICANE.turn * RAD)) + CHICANE.diag * Math.sin(CHICANE.turn * RAD);
const KNOT = 10; // px between a car's retargets through the braking zones and bends
const KNOT_STRAIGHT = 48; // and on the straights
const LINE_MAX = 12; // how far off the centre a car's line can go (its edge touches the kerb)
const OFF = 30; // how far off-screen a car goes at either end
const PUCK = 22; // a car on the track
const ROAD_PUCK = 20; // a car on a zone road
const PARK_PUCK = 18; // a garage car
const ROAD_GAP = 10; // the garage road sits this far below the track's lower edge
const ROAD_GAP_UP = 7; // the pit lane and podium sit this far above the exit straight's upper edge
const BAY_PAD = 2; // above-track roads: bays from the road's top
const ZONE_PAD = 10;
const ZONE_GAP = 8;
const RAMP_W = 28; // slip roads: entry at a road's left end, exit at its right
const DRIVE_Y = 13; // a road's driving lane, from its top
const DIVIDER_Y = 25;
const SLOT_TOP = 30;
const SLOT = 30; // a bay (square)
const SLOT_GAP = 6;
// Where bays start: garage cars back in, so their bays can sit under the entry;
// pit boxes and podium spots are driven into nose-first, so leave room.
const BAY_X0 = { idle: 8, blocked: RAMP_W + 12, done: RAMP_W + 12 };
const ZONE_KINDS = ["idle", "blocked", "done"];
const ZONE_TITLE = { idle: "GARAGE", blocked: "PIT LANE", done: "PODIUM" };

// Surfaces
const ASPHALT = "#16171b";
const EDGE_LINE = "#e5e7eb40";
const PAINT = "#ffffff14";

/** Stable small hash for team colours. */
function hash(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

const teamColor = (a) => TEAM[hash(a.space || a.space_name || "") % TEAM.length];

/** The best human name: pane name, terminal title, a named tab, then the space. */
function label(a) {
  const named = (v) => v && !/^\d+$/.test(v.trim()) ? v.trim() : "";
  return named(a.pane_name) || named(a.title) || named(a.tab_name) || a.space_name || a.address;
}

/** Three-letter driver code from the agent's best name. */
function code(a) {
  const name = label(a).replace(/[^A-Za-z0-9 ]+/g, " ").trim();
  const words = name.split(/\s+/).filter(Boolean);
  const raw = words.length >= 3 ? words.slice(0, 3).map((w) => w[0]).join("") : (words.join("") || "AGT").slice(0, 3);
  return raw.toUpperCase().padEnd(3, "X");
}

/** Lap time from total spend: speed grows linearly with money, with no cap. */
function lapMs(usd) {
  return Math.round(LAP_MS / (1 + Math.max(0, usd || 0) / USD_PER_BASE_SPEED));
}

const money = (usd) => `$${(usd || 0).toFixed(2)}`;

const carNumber = (a) => (a.address.match(/\d+/g) || ["0"]).join("").slice(-2);

/** Tyre compound by agent program: soft, medium or hard. */
function tyre(a) {
  const app = (a.app || "").toLowerCase();
  if (app.includes("claude")) return { letter: "S", color: "#ff2d3a", name: "Claude Code" };
  if (app.includes("codex")) return { letter: "M", color: "#ffd60a", name: "Codex" };
  return { letter: "H", color: "#e5e7eb", name: a.app || "Agent" };
}

/** Race order: needs-you first, then finished, then running (longest first), then idle. */
function order(list) {
  return [...list].sort((x, y) => {
    const r = (RANK[x.status] ?? 9) - (RANK[y.status] ?? 9);
    if (r) return r;
    return (x.since ?? Infinity) - (y.since ?? Infinity);
  });
}

/** Timing tower order: running cars first (shortest-running first), then
 *  needs-you, then finished and idle cars by most recent finish. `since` is when
 *  the agent last changed state; looking at a done agent leaves it alone. */
function towerOrder(list) {
  const group = (a) => (a.status === "working" ? 0 : a.status === "blocked" ? 1 : 2);
  return [...list].sort((x, y) => group(x) - group(y) || (y.since ?? -Infinity) - (x.since ?? -Infinity));
}

function lapOf(a, now) {
  if (!a.since) return 1;
  return Math.max(1, Math.floor((now - a.since) / 60000) + 1);
}

const focusAgent = (a) => run("pane.focus", { pane: a.pane });

const zoneOf = (status) => (status === "working" ? "track" : status === "blocked" ? "blocked" : status === "done" ? "done" : "idle");

/** A car seen from above, filling its parent: a team-coloured puck in a ring of
 *  its tyre colour, with its driver code unless `bare`. */
function puck(a, size, bare = false) {
  return div()
    .size_full()
    .rounded_full()
    .bg(tyre(a).color)
    .p(2)
    .child(
      div()
        .size_full()
        .rounded_full()
        .bg(teamColor(a))
        .border(1)
        .border_color("#0b0b0d")
        .flex()
        .items_center()
        .justify_center()
        .when(!bare, (el) =>
          el.child(div().text_size(Math.max(6, Math.round(size * 0.32))).font_bold().text_color("#0b0b0d").child(code(a))),
        ),
    );
}

/** The safety car: drawn by scPuck, driven like any other car. */
const SAFETY_CAR = { address: "__sc", sc: true };
function scPuck(size) {
  return div()
    .size_full()
    .rounded(5)
    .bg(SC_COLOR)
    .border(1)
    .border_color("#0b0b0d")
    .flex()
    .items_center()
    .justify_center()
    .child(div().text_size(Math.max(6, Math.round(size * 0.36))).font_bold().italic().text_color("#0b0b0d").child("SC"))
    .child(div().absolute().top(1).left(4).w(size - 10).h(2).rounded(1).bg("#ffffff77").loop("opacity", { from: 0.2, to: 1, period: 500 }));
}

/** A point on a cubic Bezier curve. */
function bezier(p0, p1, p2, p3, t) {
  const u = 1 - t;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
  };
}

export default class PitWall extends View {
  init(_props, cx) {
    this.view = props()?.view === "tower" ? "tower" : "track";
    this.now = Date.now();
    this.width = 800;
    this.height = 150;
    this.sim = new Map(); // address -> a car on track: { u (centre-line index), d (offset), v (px/ms), line, V, exit, ... }
    this.simLast = 0;
    this.dest = new Map(); // address -> { spot, to }: where a moving car is ultimately headed
    this.costs = {}; // address -> total USD spent by its Claude Code session
    this.ghosts = new Map(); // address -> a car driving between track and zones
    this.ghostSeq = 0;
    this.prev = null; // last agents() snapshot, to spot status changes
    this.ev = null; // the race event in progress: { kind, t0, ... }
    this.evNext = Date.now() + rnd(...EVENTS.first);

    this.readCosts(cx);
    cx.timer.every(5000, (cx) => this.readCosts(cx));

    // Lap clock for the tower's "LAP n" (data, once a minute is plenty).
    cx.timer.every(30000, (cx) => {
      this.now = Date.now();
      cx.notify();
    });

    if (this.view === "track") {
      cx.timer.every(TICK, (cx) => this.tick(cx));
      // Data poll for status changes; only redraws when something moved.
      cx.timer.every(200, (cx) => this.watchMoves(cx));
    }
  }

  /** Refresh each agent's spend from the status line's cost files. */
  readCosts(cx) {
    const list = agents();
    cx.spawn(async (cx) => {
      let changed = false;
      for (const a of list) {
        const text = await readTextFile(`${home()}/${COST_DIR}/${a.address}.json`);
        let usd = 0;
        try {
          usd = Number(JSON.parse(text || "{}").usd) || 0;
        } catch {}
        if (this.costs[a.address] !== usd) {
          this.costs[a.address] = usd;
          changed = true;
        }
      }
      if (changed) cx.notify();
    });
  }

  lapOfCar(a) {
    return lapMs(this.costs[a.address]);
  }

  // ---------- Race simulation ----------

  /** Move every car on track on by one tick. Data only: positions are drawn
   *  with short linear transitions, so motion looks continuous. */
  tick(cx) {
    const now = Date.now();
    const dt = Math.min(250, Math.max(1, now - (this.simLast || now - TICK)));
    this.simLast = now;
    if (window()?.visible === false) return;
    const live = new Map(agents().map((a) => [a.address, a]));
    for (const ad of [...this.sim.keys()]) if (!live.has(ad) && !this.sim.get(ad).sc) this.sim.delete(ad);
    this.events(cx, now);
    // Working cars not yet on track roll in from the left, one at a time, with a gap.
    const seen = new Map((this.prev || []).map((a) => [a.address, a.status]));
    for (const a of order([...live.values()])) {
      if (a.status !== "working" || seen.get(a.address) !== "working") continue;
      if (this.sim.has(a.address) || this.ghosts.has(a.address)) continue;
      if (![...this.sim.values()].some((c) => c.u < 70)) this.spawn(a, 0);
      break;
    }
    if (!this.sim.size) {
      if (this.ev) {
        cx.notify(); // rain and marshals still move
        return;
      }
      if (this.simDrawn) {
        this.simDrawn = false;
        cx.notify();
      }
      return;
    }
    this.simDrawn = true;
    const cars = [...this.sim.values()].sort((p, q) => q.u - p.u); // leader first
    for (const c of cars) this.step(cx, c, cars, dt, now);
    cx.notify();
  }

  /** One car, one tick: pick a line and a speed, avoid traffic, move. */
  step(cx, c, cars, dt, now) {
    const g = this.geom();
    const last = g.pts.length - 1;
    c.jump = false;
    const i = Math.min(last, Math.max(0, Math.floor(c.u)));
    const x = g.pts[i].x;
    let vt = c.line.v[i] * c.V; // what this car's line and physics allow here
    let dWant = c.line.dAt(x);
    const ev = this.ev;
    const sc = ev?.kind === "safety" ? this.sim.get("__sc") : null;
    let noPass = !!c.sc;
    if (ev?.kind === "rain") vt *= 1 - this.rainK(now) * EVENTS.rain.grip * (1 - c.line.v[i]) / 0.6;
    if (sc && !c.sc) {
      // Safety car: everyone slows, lines up single file, no overtaking.
      vt = Math.min(vt, sc.V * 1.4);
      dWant = 0;
      noPass = true;
    }
    if (ev?.kind === "yellow" && this.inSector(x, ev.sector)) {
      vt = Math.min(vt, c.line.v[i] * c.V * EVENTS.yellow.slow);
      noPass = true;
    }
    if (ev?.kind === "debris" && !ev.cleared) {
      // Slow past it, and steer round it.
      const dist = ev.u - c.u;
      if (dist > -20 && dist < 160) {
        vt *= ev.m ? 0.6 : 0.85;
        if (Math.abs(c.d - ev.d) < PUCK / 2 + 6) dWant = ev.d + (ev.d > 0 ? -1 : 1) * (PUCK / 2 + 7);
        noPass = true;
      }
    }
    // A spin: in the first bend of the chicane the chosen car runs wide onto the
    // outside kerb, stops, then rejoins from rest.
    if (ev?.kind === "spin" && !ev.car && !c.sc && !c.exit && x > g.x0 - 4 && x < g.x0 + 22) {
      ev.car = c.addr;
      ev.until = 0;
      c.spin = { t0: now, d: -g.bends[0].side * (TRACK_H / 2 - 9) };
    }
    if (c.spin) {
      if (now - c.spin.t0 > EVENTS.spin.ms) {
        c.spin = null;
        if (ev?.kind === "spin") this.endEvent(now);
      } else {
        vt = 0;
        dWant = c.spin.d;
      }
    }

    // Heading for a slip road: keep low and brake down to the turn-in speed in time.
    if (c.exit && !c.exit.wrap) {
      const dist = c.exit.u - c.u;
      if (dist < 180) dWant = c.exit.d;
      vt = Math.min(vt, Math.sqrt(SIM.exitV ** 2 + 2 * SIM.brake * Math.max(0, dist)));
    }

    // Finishing a pass: hold the passing side until clear of the other car.
    if (c.pass) {
      const o = this.sim.get(c.pass.addr);
      if (!o || o.u < c.u - PUCK - 4 || now > c.pass.until) c.pass = null;
      else dWant = c.pass.d;
    }

    // Traffic: the nearest car ahead on an overlapping line.
    const overlaps = (o, d) => Math.abs(o.d - d) < PUCK + 1;
    let ahead = null;
    for (const o of cars) {
      if (o !== c && o.u > c.u && o.u - c.u < SIM.look && overlaps(o, c.d) && (!ahead || o.u < ahead.u)) ahead = o;
    }
    const inBends = x > g.x0 - 20 && x < g.xh + 10; // no passing through the right-left
    if (ahead && !inBends && ahead.u - c.u < DRS.range + PUCK) c.drs = now; // in the tow
    if (ahead) {
      const gap = ahead.u - c.u - SIM.gap;
      if (ahead.v < vt || gap < 12) {
        ahead.chased = now;
        const dPass = (ahead.d >= 0 ? -1 : 1) * LINE_MAX;
        const canPass = ahead.spin || (!inBends && !noPass);
        if (!c.pass && canPass && Math.abs(dPass - ahead.d) >= PUCK + 1 && this.clearSide(c, cars, dPass, ahead)) {
          c.pass = { addr: ahead.addr, d: dPass, until: now + 3000 };
          dWant = dPass;
        } else if (!c.pass) {
          vt = Math.min(vt, ahead.v + Math.max(0, gap) * 0.004); // tuck in behind
        }
      }
    }
    if (c.pass && now - (c.drs || 0) < DRS.ms) vt *= DRS.boost; // slipstream

    // A car being chased leaves room: it keeps to the side it's already on.
    if (c.chased && now - c.chased < 400 && !c.exit && !c.pass && !c.spin && !sc) dWant = (c.d >= 0 ? 1 : -1) * LINE_MAX;

    // Steer toward the wanted line, but never sideways into a car alongside.
    const maxLat = SIM.lat * dt;
    let d = c.d + Math.max(-maxLat, Math.min(maxLat, dWant - c.d));
    const dMax = c.spin ? TRACK_H / 2 - 9 : LINE_MAX;
    d = Math.max(-dMax, Math.min(dMax, d));
    const squeezed = cars.some(
      (o) => o !== c && Math.abs(o.u - c.u) < PUCK + 1 && Math.abs(o.d - d) < PUCK + 1 && Math.abs(o.d - d) < Math.abs(o.d - c.d),
    );
    if (!squeezed) c.d = d;

    // Speed: brake hard, accelerate gently.
    const brake = c.spin ? SIM.brake * 2 : SIM.brake;
    c.v = vt > c.v ? Math.min(vt, c.v + SIM.accel * c.V * dt) : Math.max(vt, c.v - brake * dt);
    let u = c.u + c.v * dt;
    // Never drive into the car ahead.
    for (const o of cars) {
      if (o !== c && o.u > c.u && overlaps(o, c.d) && u > o.u - (PUCK + 1)) {
        u = Math.max(c.u, o.u - (PUCK + 1));
        c.v = Math.min(c.v, o.v);
      }
    }
    c.u = u;

    // Reached its slip road: hand over to the drive into the zone.
    if (c.exit && !c.exit.wrap && c.u >= c.exit.u) {
      this.sim.delete(c.addr);
      c.exit.go(cx, { ...this.carPos(c), s: PUCK });
      return;
    }
    // Off the right edge: straight round to the left for its next lap, on a new line.
    if (c.u >= last) {
      const a = agents().find((ag) => ag.address === c.addr);
      Object.assign(c, a ? this.newLine(a) : {}, { u: 0, jump: true, hist: [], pass: null });
      if (c.exit) c.exit.wrap = false;
    }
    const pos = this.carPos(c);
    c.x = pos.x;
    c.y = pos.y;
    c.hist.push({ t: now, x: pos.x, y: pos.y });
    while (c.hist.length > 1 && now - c.hist[0].t > 400) c.hist.shift();
  }

  // ---------- Race events ----------

  /** Start the next event when it's due; move the one in progress on. */
  events(cx, now) {
    const ev = this.ev;
    if (ev) return this.evStep(cx, ev, now);
    if (now < this.evNext) return;
    const racing = [...this.sim.values()].filter((c) => !c.sc).length;
    if (!racing) {
      this.evNext = now + 15000; // save it for when someone's out there
      return;
    }
    const ok = { safety: racing >= 2, spin: true, yellow: true, rain: true, debris: true };
    const kinds = Object.keys(EVENTS.weights).filter((k) => ok[k]);
    let r = Math.random() * kinds.reduce((sum, k) => sum + EVENTS.weights[k], 0);
    const kind = kinds.find((k) => (r -= EVENTS.weights[k]) < 0) || kinds[0];
    this.startEvent(cx, kind, now);
  }

  startEvent(cx, kind, now) {
    const g = this.geom();
    const ev = (this.ev = { kind, t0: now });
    if (kind === "safety") {
      ev.phase = "out";
      this.deploySafetyCar(cx);
    } else if (kind === "spin") {
      ev.until = now + 40000; // nobody reached the chicane: call it off
    } else if (kind === "yellow") {
      const cars = [...this.sim.values()].filter((c) => !c.sc);
      const c = cars[Math.floor(Math.random() * cars.length)];
      ev.sector = c ? this.sectorAt(c.x) : 1;
      ev.until = now + EVENTS.yellow.ms;
    } else if (kind === "rain") {
      ev.until = now + rnd(...EVENTS.rain.ms);
    } else if (kind === "debris") {
      // Somewhere on a straight, clear of the chicane.
      const spans = [[START_X + 60, g.x0 - 80], [g.x1 + 60, this.width - 60]].filter(([a, b]) => b > a);
      const [a, b] = spans[Math.floor(Math.random() * spans.length)];
      const x = rnd(a, b);
      ev.u = this.uAt(x);
      ev.d = rnd(-LINE_MAX, LINE_MAX);
      Object.assign(ev, g.off(g.pts[ev.u], ev.d));
      ev.sector = this.sectorAt(x);
    }
  }

  evStep(cx, ev, now) {
    if (ev.until && now > ev.until) {
      if (ev.kind === "spin") this.endEvent(now);
      else if (ev.kind !== "safety") this.endEvent(now);
      return;
    }
    if (ev.kind === "safety" && ev.phase === "out" && now - ev.t0 > EVENTS.safety.ms) {
      const sc = this.sim.get("__sc");
      if (!sc) return; // still pulling out
      ev.phase = "in";
      // In this lap: up to the pit entry and off the track.
      const z = this.road("blocked");
      const xe = z.left + RAMP_W / 2;
      const u = this.uAt(Math.max(this.offLeft(), xe - 34));
      sc.exit = {
        u,
        d: LINE_MAX,
        wrap: u <= sc.u + 2,
        go: (cx, pos) => {
          const b = this.pathFrom(pos, "blocked");
          b.curve({ x: xe + 6, y: b.cur.y }, { x: xe - 6, y: z.laneY }, { x: xe + 30, y: z.laneY, s: PUCK }, ROAD_SPEED * 1.5);
          b.along(z.right - RAMP_W - 24);
          this.runPath(cx, SAFETY_CAR, pos, b.steps, () => this.endEvent(Date.now()));
        },
      };
    }
    if (ev.kind === "debris") {
      const { marshal, walk, hold } = EVENTS.debris;
      const t = now - ev.t0 - marshal;
      if (t < 0) return;
      const g = this.geom();
      const side = ev.d > 0 ? 1 : -1; // the marshal comes from the nearer edge
      const post = g.off(g.pts[ev.u], side * (TRACK_H / 2 + 7));
      if (!ev.m) ev.m = { ...post, dur: 0 };
      else if (t > 100 && t < 100 + walk + hold && ev.m.dur === 0) ev.m = { x: ev.x, y: ev.y, dur: walk };
      else if (t >= 100 + walk + hold && !ev.cleared) {
        ev.cleared = true;
        ev.m = { ...post, dur: walk };
      } else if (t > 100 + walk * 2 + hold + 200) this.endEvent(now);
    }
  }

  endEvent(now) {
    this.ev = null;
    this.evNext = now + rnd(...EVENTS.every);
  }

  /** Out of the pit lane, down the exit slip road (waiting for a gap) and onto the track. */
  deploySafetyCar(cx) {
    const z = this.road("blocked");
    const start = { x: z.left + RAMP_W + 40, y: z.laneY, s: PUCK };
    const b = this.pathFrom(start, "blocked");
    const xr = z.right - RAMP_W / 2;
    b.along(xr - 30);
    const xm = xr + 34;
    const um = this.uAt(xm);
    b.wait(() => this.gapAt(um));
    const y = this.laneY(0, xm);
    b.curve({ x: xr + 6, y: b.cur.y }, { x: xr - 6, y }, { x: xm, y, s: PUCK }, ROAD_SPEED * 1.5);
    this.runPath(cx, SAFETY_CAR, start, b.steps, (end) => {
      const g = this.geom();
      g.scLine ??= g.plan(() => 0);
      const line = g.scLine;
      const c = {
        addr: "__sc",
        sc: true,
        u: um,
        d: this.trackY(end.x) - end.y,
        v: ROAD_SPEED * 1.5,
        line,
        V: (line.T / LAP_MS) * EVENTS.safety.speed,
        exit: null,
        pass: null,
        chased: 0,
        hist: [],
        jump: true,
      };
      Object.assign(c, this.carPos(c));
      this.sim.set(c.addr, c);
    });
  }

  /** How hard it's raining, 0 to 1 (it fades in and out). */
  rainK(now) {
    const ev = this.ev;
    if (ev?.kind !== "rain") return 0;
    const f = EVENTS.rain.fade;
    return Math.max(0, Math.min(1, (now - ev.t0) / f, (ev.until - now) / f));
  }

  /** Sector starts: S1 at the start line, S2 and S3 at the thirds. */
  sectorAt(x) {
    return x >= (this.width * 2) / 3 || x < START_X ? 2 : x >= this.width / 3 ? 1 : 0;
  }

  inSector(x, k) {
    return this.sectorAt(x) === k;
  }

  /** Room on side d for c to pass: nobody else there from just behind to its look-ahead. */
  clearSide(c, cars, d, ahead) {
    return !cars.some((o) => o !== c && o !== ahead && o.u > c.u - PUCK - 6 && o.u < c.u + SIM.look && Math.abs(o.d - d) < PUCK + 1);
  }

  /** Nothing on track near a merge point (centre-line index um). */
  gapAt(um) {
    return ![...this.sim.values()].some((c) => c.u > um - SIM.merge[0] && c.u < um + SIM.merge[1]);
  }

  /** A fresh line for a lap, and the top speed that makes it take this car's lap time. */
  newLine(a) {
    const line = this.racingLine();
    return { line, V: line.T / this.lapOfCar(a) };
  }

  /** Put a car on track at centre-line index u (offset d, speed v px/ms). */
  spawn(a, u, d, v) {
    const g = this.geom();
    const fresh = this.newLine(a);
    const i = Math.min(g.pts.length - 1, Math.floor(u));
    const c = {
      addr: a.address,
      u,
      d: d ?? fresh.line.dAt(g.pts[i].x),
      v: v ?? fresh.line.v[i] * fresh.V,
      ...fresh,
      exit: null,
      pass: null,
      chased: 0,
      hist: [],
      jump: true,
    };
    const pos = this.carPos(c);
    Object.assign(c, pos);
    this.sim.set(a.address, c);
    return c;
  }

  /** Where a sim car is on screen. */
  carPos(c) {
    const g = this.geom();
    const last = g.pts.length - 1;
    const i = Math.min(last - 1, Math.max(0, Math.floor(c.u)));
    const f = Math.min(1, Math.max(0, c.u - i));
    const a = g.pts[i], b = g.pts[i + 1];
    const q = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, phi: a.phi + (b.phi - a.phi) * f };
    return g.off(q, c.d);
  }

  /** Where a car was `ago` ms back, for its trail. */
  histAt(c, t) {
    let h = c.hist[0] || c;
    for (const e of c.hist) if (e.t <= t) h = e;
    return h;
  }

  /** Centre-line index at x. */
  uAt(x) {
    const pts = this.geom().pts;
    let lo = 0, hi = pts.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (pts[m].x < x) lo = m + 1;
      else hi = m;
    }
    return lo;
  }

  // ---------- Chicane ----------

  /** The track's centre line, sampled every ~1px of arc length from offLeft to
   *  offRight, with its two bends and an offset helper. Cached per width. */
  geom() {
    if (this._geom && this._geom.w === this.width) return this._geom;
    const { R, turn, diag, flat } = CHICANE;
    const th = turn * RAD;
    const arc = R * th;
    const H = 2 * R * Math.sin(th) + diag * Math.cos(th); // width of the hard right-left
    const x0 = this.width / 2 - (H + flat) / 2; // where the flick starts
    const xh = x0 + H + flat; // past the second corner (cars are back on the power)
    const x1 = xh; // where the track is on the exit straight
    const mid = TRACK_H / 2; // centre of the entry straight
    const xs = this.offLeft();
    const pieces = [
      [x0 - xs, 0], [arc, th, true], [diag, 0], [arc, -th, true],
      [Math.max(1, this.offRight() - (x0 + H)), 0],
    ];
    const pts = [];
    const bends = []; // { i0, i1, side, hard }: side +1 = inside is the upper edge
    let x = xs, y = mid, phi = 0;
    pts.push({ x, y, phi });
    for (const [len, dphi, hard] of pieces) {
      const n = Math.max(1, Math.round(len));
      const i0 = pts.length - 1;
      for (let k = 0; k < n; k++) {
        const pm = phi + dphi / n / 2;
        x += (Math.cos(pm) * len) / n;
        y += (Math.sin(pm) * len) / n;
        phi += dphi / n;
        pts.push({ x, y, phi });
      }
      if (dphi) bends.push({ i0, i1: pts.length - 1, side: dphi < 0 ? 1 : -1, hard: !!hard });
    }
    // Offset d px to the left of travel (up, on the straights).
    const off = (q, d) => ({ x: q.x + d * Math.sin(q.phi), y: q.y - d * Math.cos(q.phi) });
    // A path's plan: knots along it with the fraction of the lap at each. Speed
    // comes from the physics above, so it depends on the line the car takes.
    const plan = (dAt) => {
      const P = pts.map((q) => off(q, dAt(q.x)));
      const n = P.length;
      const ds = P.map((o, i) => (i ? Math.hypot(o.x - P[i - 1].x, o.y - P[i - 1].y) : 0));
      // Curvature from the circle through points `span` either side.
      const k = PHYS.span;
      const lim = P.map((o, i) => {
        const a = P[Math.max(0, i - k)], c = P[Math.min(n - 1, i + k)];
        const ab = Math.hypot(o.x - a.x, o.y - a.y), bc = Math.hypot(c.x - o.x, c.y - o.y), ac = Math.hypot(c.x - a.x, c.y - a.y);
        const cross = Math.abs((o.x - a.x) * (c.y - a.y) - (o.y - a.y) * (c.x - a.x));
        const curv = ab && bc && ac ? (2 * cross) / (ab * bc * ac) : 0;
        return curv > 1e-6 ? Math.min(1, Math.sqrt(PHYS.grip / curv)) : 1;
      });
      // Accelerate forward (fading with speed), then brake backward.
      const v = lim.slice();
      v[0] = Math.min(1, lim[0]);
      for (let i = 1; i < n; i++) {
        const u = v[i - 1];
        v[i] = Math.min(lim[i], Math.sqrt(u * u + 2 * PHYS.accel * (1 - u * u) * ds[i]));
      }
      for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] * v[i + 1] + 2 * PHYS.brake * ds[i + 1]));
      // Knots: close together wherever the car is off top speed.
      const knots = [];
      let t = 0, sLen = 0, lastKnot = -1e9;
      for (let i = 0; i < n; i++) {
        if (i) {
          sLen += ds[i];
          t += ds[i] / Math.max(0.05, (v[i] + v[i - 1]) / 2);
        }
        const gap = v[i] < 0.6 ? KNOT : v[i] < 0.85 ? KNOT * 2 : v[i] < 0.97 ? KNOT * 3 : KNOT_STRAIGHT;
        if (i === 0 || i === n - 1 || sLen - lastKnot >= gap) {
          knots.push({ x: P[i].x, y: P[i].y, t });
          lastKnot = sLen;
        }
      }
      knots.forEach((kn) => (kn.f = t ? kn.t / t : 0));
      knots.v = v; // share of top speed at each centre-line sample
      knots.T = t; // lap length in px at top speed
      knots.dAt = dAt;
      return knots;
    };
    this._geom = { w: this.width, pts, bends, off, mid, x0, xh, x1, H, plan, plans: LANES.map((y) => plan(() => mid - y)) };
    return this._geom;
  }

  /** A fresh racing line for one lap: it wanders across the track on the
   *  straights and goes outside, apex, outside through each bend of the chicane,
   *  with its own commitment. Returns a plan (knots with lap fractions). */
  racingLine() {
    const g = this.geom();
    const a = LINE_MAX * rnd(0.45, 1); // how hard this car attacks the kerbs
    const apexX = g.bends.map((b) => g.pts[(b.i0 + b.i1) >> 1].x);
    const ctrl = [];
    const wander = (xa, xb) => {
      for (let x = xa; x < xb; x += rnd(160, 280)) ctrl.push([x, rnd(-LINE_MAX, LINE_MAX)]);
    };
    wander(this.offLeft(), g.x0 - CHICANE.brake);
    ctrl.push([g.x0 - CHICANE.brake * 0.4, -g.bends[0].side * a * rnd(0.6, 1)]); // wide on entry
    // Clip both apexes of the flick.
    g.bends.forEach((b, i) => ctrl.push([apexX[i], b.side * a * (b.hard ? 1 : rnd(0.3, 0.7))]));
    ctrl.push([g.x1 + 40, rnd(-LINE_MAX, LINE_MAX)]); // drift out onto the straight
    wander(g.x1 + 200, this.offRight());
    ctrl.push([this.offRight() + 1, rnd(-LINE_MAX, LINE_MAX)]);
    ctrl.sort((p, q) => p[0] - q[0]);
    const dAt = (x) => {
      if (x <= ctrl[0][0]) return ctrl[0][1];
      for (let i = 0; i < ctrl.length - 1; i++) {
        const [xa, da] = ctrl[i], [xb, db] = ctrl[i + 1];
        if (x <= xb) {
          const u = (x - xa) / (xb - xa || 1);
          return da + (db - da) * u * u * (3 - 2 * u);
        }
      }
      return ctrl[ctrl.length - 1][1];
    };
    return g.plan(dAt);
  }

  /** The track's centre-line height at x. */
  trackY(x) {
    return this.geom().pts[this.uAt(x)].y;
  }

  /** A lane's height at x (lane 0 upper, 1 lower). */
  laneY(lane, x) {
    return this.atX(this.geom().plans[lane], x).y;
  }

  /** Point on a lane plan at lap fraction f. */
  atFraction(ks, f) {
    if (f <= 0) return ks[0];
    for (let i = 0; i < ks.length - 1; i++) {
      const a = ks[i], b = ks[i + 1];
      if (f <= b.f) {
        const u = b.f > a.f ? (f - a.f) / (b.f - a.f) : 0;
        return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, f };
      }
    }
    return ks[ks.length - 1];
  }

  /** Point (and lap fraction) on a lane plan at x. */
  atX(ks, x) {
    if (x <= ks[0].x) return ks[0];
    for (let i = 0; i < ks.length - 1; i++) {
      const a = ks[i], b = ks[i + 1];
      if (x <= b.x) {
        const u = b.x > a.x ? (x - a.x) / (b.x - a.x) : 0;
        return { x, y: a.y + (b.y - a.y) * u, f: a.f + (b.f - a.f) * u };
      }
    }
    return ks[ks.length - 1];
  }

  render() {
    return this.view === "tower" ? this.renderTower() : this.renderTrack();
  }

  // ---------- Timing tower ----------

  renderTower() {
    const t = theme();
    const list = towerOrder(agents());
    setAgentOrder(list.map((a) => a.address));
    const needYou = list.filter((a) => a.status === "blocked").length;

    const header = h_flex()
      .flex_none()
      .h(30)
      .px(10)
      .gap(8)
      .items_center()
      .bg(t.accent)
      .text_color(t.accent_foreground)
      .child(div().text_size(12).font_bold().italic().child("LIVE TIMING"))
      .child(div().flex_1())
      .child(div().text_size(11).font_semibold().child(needYou ? `${needYou} BOX` : `${list.length} ${list.length === 1 ? "CAR" : "CARS"}`));

    const rows = list.map((a, i) => this.towerRow(a, i, t));

    return v_flex()
      .id("root")
      .size_full()
      .bg(t.chrome)
      .child(header)
      .child(
        list.length === 0
          ? div().p(12).text_size(12).text_color(t.dim).child("No cars on the grid. Start an agent to go racing.")
          : v_flex().id("tower-rows").flex_1().min_h(0).overflow_y_scrollbar().children(rows),
      );
  }

  towerRow(a, i, t) {
    const ty = tyre(a);
    const status = a.status;
    let value;
    if (status === "blocked") {
      value = div()
        .px(6)
        .rounded(3)
        .bg(t.blocked)
        .text_color("#111111")
        .text_size(10)
        .font_bold()
        .child("BOX")
        .loop("opacity", { from: 0.45, to: 1, period: 900 });
    } else if (status === "done") {
      value = h_flex()
        .gap(4)
        .items_center()
        .text_color(t.done)
        .child(svg(`${ASSETS}/flag.svg`).size(12).text_color(t.done))
        .child(div().text_size(11).font_bold().child("FIN"));
    } else if (status === "working") {
      value = div().text_size(11).font_semibold().text_color(t.working).child(`LAP ${lapOf(a, this.now)}`);
    } else {
      value = div().text_size(11).text_color(t.dim).child("GARAGE");
    }

    return h_flex()
      .id(`tower-${a.address}`)
      .flex_none()
      .h(30)
      .pr(8)
      .gap(7)
      .items_center()
      .cursor_pointer()
      .border_b(1)
      .border_color(t.border)
      .when(a.focused, (el) => el.bg(t.selected))
      .hover((el) => el.bg(t.hover))
      .tooltip(`${label(a)} · ${a.space_name} · ${ty.name}`)
      .on_click(() => focusAgent(a))
      .child(
        div()
          .flex_none()
          .w(26)
          .h_full()
          .flex()
          .items_center()
          .justify_center()
          .bg(i < 3 ? t.raised : t.surface)
          .text_size(11)
          .font_bold()
          .text_color(i === 0 ? t.foreground : t.muted)
          .child(String(i + 1)),
      )
      .child(div().flex_none().w(3).h(18).rounded(1).bg(teamColor(a)))
      .child(div().flex_none().w(30).text_size(12).font_bold().italic().text_color(t.foreground).child(code(a)))
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(label(a)))
      .child(
        div()
          .flex_none()
          .size(14)
          .rounded_full()
          .border(2)
          .border_color(ty.color)
          .flex()
          .items_center()
          .justify_center()
          .text_size(7)
          .font_bold()
          .text_color(ty.color)
          .child(ty.letter),
      )
      .child(h_flex().flex_none().w(52).justify_end().child(value));
  }

  // ---------- Circuit geometry ----------

  offLeft() {
    return -OFF;
  }

  offRight() {
    return this.width + OFF;
  }

  /** A zone road, all flat: where it is and where its lane, divider, bays and
   *  title sit (absolute). The garage hangs under the high entry straight, left
   *  of the chicane; the pit lane and podium sit above the low exit straight,
   *  right of it, with their lane along the track and their bays above. */
  road(kind) {
    const g = this.geom();
    g.zones ??= {};
    if (g.zones[kind]) return g.zones[kind];
    const half = TRACK_H / 2;
    let z;
    if (kind === "idle") {
      const left = ZONE_PAD;
      const right = Math.max(left + 200, g.x0 - 70); // merge before the chicane's braking zone
      const top = this.trackY(left) + half + ROAD_GAP;
      z = { left, right, above: false, top, h: SLOT_TOP + SLOT + 8 };
      Object.assign(z, { laneY: top + DRIVE_Y, divY: top + DIVIDER_Y, bayY: top + SLOT_TOP, titleY: top + 3 });
    } else {
      const x0 = g.x1 + 20;
      const w = (this.width - ZONE_PAD - x0 - ZONE_GAP) / 2;
      const left = kind === "blocked" ? x0 : x0 + w + ZONE_GAP;
      const right = left + w;
      const bottom = this.trackY(left) - half - ROAD_GAP_UP;
      const h = BAY_PAD + SLOT + 3 + 22;
      const top = bottom - h;
      z = { left, right, above: true, top, h };
      Object.assign(z, { laneY: bottom - 11, divY: top + BAY_PAD + SLOT + 2, bayY: top + BAY_PAD, titleY: bottom - 17 });
    }
    z.w = z.right - z.left;
    return (g.zones[kind] = z);
  }

  /** A zone road's left and right edges. */
  roadEdges(kind) {
    const { left, right } = this.road(kind);
    return { left, right };
  }

  /** Bay lefts on a road (relative to the road), and how many to draw (empty ones too). */
  bayLefts(kind, n) {
    const room = this.road(kind).w - BAY_X0[kind] - RAMP_W - 8;
    const want = SLOT + SLOT_GAP;
    const pitch = n * want > room ? Math.max(14, room / n) : want;
    const count = Math.max(n, Math.floor((room + SLOT_GAP) / pitch));
    return Array.from({ length: count }, (_, i) => BAY_X0[kind] + i * pitch);
  }

  /** A bay's centre on a road. */
  baySpot(kind, i, n) {
    const z = this.road(kind);
    return {
      x: z.left + this.bayLefts(kind, n)[i] + SLOT / 2,
      y: z.bayY + SLOT / 2,
      s: kind === "idle" ? PARK_PUCK : ROAD_PUCK,
    };
  }

  /** Where each parked car sits, by address, for a snapshot of agents. */
  chipSpots(list) {
    const spots = {};
    const all = order(list);
    for (const kind of ZONE_KINDS) {
      const cars = all.filter((a) => zoneOf(a.status) === kind);
      cars.forEach((a, i) => (spots[a.address] = this.baySpot(kind, i, cars.length)));
    }
    return spots;
  }

  // ---------- Moves between track and zones ----------

  watchMoves(cx) {
    if (window()?.visible === false) return;
    const now = agents().map((a) => ({ ...a }));
    const prev = this.prev;
    this.prev = now;
    if (!prev) return;
    const before = new Map(prev.map((a) => [a.address, a]));
    let oldSpots = null;
    let newSpots = null;
    let changed = false;
    for (const a of now) {
      const was = before.get(a.address);
      if (!was) continue;
      if (was.status !== a.status) changed = true;
      const from = zoneOf(was.status);
      const to = zoneOf(a.status);
      if (from === to) continue;
      oldSpots ??= this.chipSpots(prev);
      newSpots ??= this.chipSpots(now);
      // Cars on track are moved by the simulation; route() just sets where they're headed.
      const start = from === "track" ? { x: this.offLeft(), y: this.laneY(1, this.offLeft()), s: PUCK } : oldSpots[a.address];
      if (start) this.route(cx, a, start, from, to === "track" ? null : newSpots[a.address], to);
    }
    // renderTrack holds changed cars at their old status until now.
    if (changed) cx.notify();
  }

  /** Send a car where its new status belongs. On track it is a sim car that
   *  drives to its zone's entry slip road; off track it is a ghost on a planned
   *  path. Every zone is a road off the track, entered at its left end and left
   *  at its right end. Garage cars back into their bays and drive out forward;
   *  pit boxes and podium spots are driven into and out of forward. */
  route(cx, a, start, from, spot, to) {
    this.dest.set(a.address, { spot, to });
    const c = this.sim.get(a.address);
    if (c) {
      // Already on track: carry on lapping, or head for the slip road.
      if (to === "track") c.exit = null;
      else this.setExit(c, a);
      return;
    }
    if (from === "track") {
      // Not on screen: it rolls in from the left.
      const n = this.spawn(a, 0);
      if (to !== "track") this.setExit(n, a);
      return;
    }

    // Out of the bay forward and into the road's driving lane.
    const b = this.pathFrom(start, from);
    const { x: sx, y: sy } = start;
    const out = this.road(from).above ? 1 : -1; // which way the lane is from the bays
    b.curve({ x: sx, y: sy + out * 14 }, { x: sx + 6, y: b.laneY(sx + 6) }, { x: sx + 32, y: b.laneY(sx + 32), s: ROAD_PUCK }, PARK_SPEED * 1.3);
    // Down the lane to the exit slip road; wait there for a gap in traffic.
    const xr = this.roadEdges(from).right - RAMP_W / 2;
    b.along(xr - 30);
    const xm = xr + 34;
    const um = this.uAt(xm);
    b.wait(() => this.gapAt(um));
    const trackY = this.laneY(out > 0 ? 0 : 1, xm);
    b.curve({ x: xr + 6, y: b.cur.y }, { x: xr - 6, y: trackY }, { x: xm, y: trackY, s: PUCK }, ROAD_SPEED * 1.5);
    // Then it's a sim car, headed wherever its status says now.
    this.runPath(cx, a, start, b.steps, (end) => {
      const n = this.spawn(a, um, this.trackY(end.x) - end.y, ROAD_SPEED * 1.5);
      if (this.dest.get(a.address)?.to !== "track") this.setExit(n, a);
    });
  }

  /** Send a sim car to its zone: it drives to the entry slip road, then parks. */
  setExit(c, a) {
    const { spot, to } = this.dest.get(a.address) || {};
    if (!spot) {
      c.exit = null;
      return;
    }
    const xe = this.roadEdges(to).left + RAMP_W / 2;
    const u = this.uAt(Math.max(this.offLeft(), xe - 34));
    c.exit = { u, d: this.road(to).above ? LINE_MAX : -LINE_MAX, wrap: u <= c.u + 2, go: (cx, pos) => this.runPath(cx, a, pos, this.parkSteps(pos, xe, spot, to)) };
  }

  /** From the track at an entry slip road, down onto the road and into the bay. */
  parkSteps(pos, xe, spot, to) {
    const b = this.pathFrom(pos, to);
    const out = this.road(to).above ? 1 : -1;
    b.curve({ x: xe + 6, y: b.cur.y }, { x: xe - 6, y: b.laneY(xe - 6) }, { x: xe + 30, y: b.laneY(xe + 30), s: ROAD_PUCK }, ROAD_SPEED * 1.5);
    const { x: sx, y: sy } = spot;
    if (to === "idle") {
      // Drive past the bay, stop, and back in.
      b.along(sx + 16);
      const xs = Math.max(b.cur.x, sx + 32);
      b.go({ x: xs, y: b.laneY(xs) }, PARK_SPEED * 1.4, "ease-out");
      b.hold(180);
      b.curve({ x: sx + 6, y: b.laneY(sx + 6) }, { x: sx, y: sy + out * 14 }, spot, PARK_SPEED);
    } else {
      // Nose-first into the box.
      b.along(sx - 32);
      const xc = Math.max(b.cur.x, sx - 6);
      b.curve({ x: xc, y: b.laneY(xc) }, { x: sx, y: sy + out * 14 }, spot, PARK_SPEED * 1.3);
    }
    return b.steps;
  }

  /** A path builder of short straight legs; corners are cubic Bezier curves
   *  sampled at one speed, so a car never changes direction sharply. */
  pathFrom(start, kind) {
    const lane = this.road(kind).laneY;
    const b = { steps: [], cur: { ...start }, laneY: () => lane };
    b.go = (p, speed, easing = "linear") => {
      const d = Math.hypot(p.x - b.cur.x, p.y - b.cur.y);
      const step = { s: b.cur.s, ...p, dur: Math.max(30, Math.round(d / speed)), easing };
      b.steps.push(step);
      b.cur = step;
    };
    b.hold = (ms) => b.steps.push({ ...b.cur, dur: ms, easing: "linear" });
    b.wait = (ok) => b.steps.push({ wait: ok });
    b.curve = (c1, c2, end, speed) => {
      const p0 = { x: b.cur.x, y: b.cur.y };
      const s0 = b.cur.s;
      const len = Math.hypot(c1.x - p0.x, c1.y - p0.y) + Math.hypot(c2.x - c1.x, c2.y - c1.y) + Math.hypot(end.x - c2.x, end.y - c2.y);
      const n = Math.max(3, Math.min(16, Math.round(len / 9)));
      for (let i = 1; i <= n; i++) {
        const t = i / n;
        b.go({ ...bezier(p0, c1, c2, end, t), s: s0 + ((end.s ?? s0) - s0) * t }, speed);
      }
    };
    b.along = (x, speed = ROAD_SPEED) => {
      // Follow the lane; flat runs collapse to one step, bends get one every 6px.
      if (x <= b.cur.x + 1) return;
      const P = [];
      for (let xi = b.cur.x + 6; xi < x; xi += 6) P.push({ x: xi, y: b.laneY(xi) });
      P.push({ x, y: b.laneY(x) });
      P.forEach((p, i) => {
        const prevY = i ? P[i - 1].y : b.laneY(b.cur.x);
        const nextY = P[i + 1]?.y;
        if (i === P.length - 1 || p.y !== prevY || nextY !== p.y) b.go(p, speed);
      });
    };
    return b;
  }

  /** Show a moving car at `start`, then take it through `steps`; it disappears
   *  (and its bay fades in) after the last one, then `onDone(end)` runs. A 0 ms
   *  step is a jump; a `wait` step holds until its test passes. */
  runPath(cx, a, start, steps, onDone) {
    const g = { key: `${a.address}-${++this.ghostSeq}`, agent: a, ...start, dur: 0, easing: "linear" };
    this.ghosts.set(a.address, g);
    cx.notify();
    const next = (cx, i) => {
      if (this.ghosts.get(a.address) !== g) return;
      if (i >= steps.length) {
        onDone?.({ x: g.x, y: g.y });
        this.ghosts.delete(a.address);
        cx.notify();
        return;
      }
      const st = steps[i];
      if (st.wait) {
        if (st.wait()) next(cx, i + 1);
        else cx.timer.after(120, (cx) => next(cx, i));
        return;
      }
      Object.assign(g, st);
      cx.notify();
      cx.timer.after(Math.max(30, st.dur), (cx) => next(cx, i + 1));
    };
    cx.timer.after(30, (cx) => next(cx, 0));
  }

  // ---------- Drawing ----------

  renderGhosts() {
    return [...this.ghosts.values()].map((g) => {
      const tr = { duration: g.dur, easing: g.easing };
      return div()
        .id(`ghost-${g.key}`)
        .absolute()
        .left(g.x - g.s / 2)
        .top(g.y - g.s / 2)
        .w(g.s)
        .h(g.s)
        .transition("left", tr)
        .transition("top", tr)
        .transition("width", tr)
        .transition("height", tr)
        .child(g.agent.sc ? scPuck(g.s) : puck(g.agent, g.s, g.s <= PARK_PUCK));
    });
  }

  /** A yellow wash over the flagged sector's tarmac. */
  yellowTint(line, fill, paint) {
    const ev = this.ev;
    if (!ev.path) {
      const g = this.geom();
      const half = TRACK_H / 2;
      const last = g.pts.length - 1;
      const spans = { 0: [[START_X, this.width / 3]], 1: [[this.width / 3, (this.width * 2) / 3]], 2: [[(this.width * 2) / 3, this.offRight()], [this.offLeft(), START_X]] }[ev.sector];
      ev.path = spans.map(([a, b]) => {
        const i0 = this.uAt(a);
        const i1 = Math.min(last, this.uAt(b));
        return fill([...line(half - KERB_W, i0, i1), ...line(-(half - KERB_W), i0, i1).reverse()]);
      });
    }
    return div().absolute().top(0).left(0).size_full().children(ev.path.map((p) => paint(p, "#facc1514")));
  }

  /** Bits of carbon fibre on the racing line. */
  renderDebris() {
    const ev = this.ev;
    if (ev?.kind !== "debris" || ev.cleared) return [];
    return [[-4, -2, "#9aa0a6", 4], [2, 1, "#c81e28", 3], [-1, 3, "#e5e7eb", 3], [4, -3, "#6b7280", 2]].map(([dx, dy, color, r]) =>
      div().absolute().left(ev.x + dx).top(ev.y + dy).size(r).rounded(1).bg(color),
    );
  }

  /** A marshal in orange, running out to the debris and back. */
  renderMarshal() {
    const m = this.ev.m;
    const tr = { duration: m.dur, easing: "ease-in-out" };
    return div()
      .id("marshal")
      .absolute()
      .left(m.x - 4)
      .top(m.y - 4)
      .size(8)
      .rounded_full()
      .bg("#fb923c")
      .border(1)
      .border_color("#0b0b0d")
      .transition("left", tr)
      .transition("top", tr);
  }

  /** Rain: a cold tint and streaks redrawn at random every frame, so they shimmer. */
  renderRain() {
    const k = this.rainK(Date.now());
    if (k <= 0) return [];
    const n = Math.round(70 * k);
    return [
      div().absolute().top(0).left(0).size_full().bg("#5b7aa6").opacity(0.12 * k),
      ...Array.from({ length: n }, () =>
        div()
          .absolute()
          .left(Math.random() * this.width)
          .top(Math.random() * this.height)
          .w(1)
          .h(rnd(5, 10))
          .bg("#b8c8e0")
          .opacity(rnd(0.2, 0.5)),
      ),
    ];
  }

  /** Race control: what's going on, under the exit straight. */
  renderRaceControl(byAddr) {
    const ev = this.ev;
    if (!ev) return [];
    const S = (k) => `S${k + 1}`;
    let color, text;
    if (ev.kind === "safety") [color, text] = [SC_COLOR, ev.phase === "in" ? "SAFETY CAR IN THIS LAP" : "SAFETY CAR DEPLOYED"];
    else if (ev.kind === "yellow") [color, text] = ["#facc15", `YELLOW FLAG · ${S(ev.sector)}`];
    else if (ev.kind === "rain") [color, text] = ["#60a5fa", "RAIN · TRACK WET"];
    else if (ev.kind === "debris") [color, text] = ["#facc15", ev.m ? "MARSHALS ON TRACK" : `DEBRIS ON TRACK · ${S(ev.sector)}`];
    else if (ev.kind === "spin" && ev.car) {
      const a = byAddr.get(ev.car);
      [color, text] = ["#facc15", `INCIDENT · CHICANE · CAR ${a ? `#${carNumber(a)} ${code(a)}` : ""} SPUN`];
    } else return [];
    const g = this.geom();
    const x = g.x1 + 24;
    return [
      h_flex()
        .absolute()
        .left(x)
        .top(this.trackY(x) + TRACK_H / 2 + 4)
        .h(12)
        .items_center()
        .gap(6)
        .text_size(9)
        .font_bold()
        .italic()
        .text_color("#ffffff80")
        .child(div().w(10).h(7).rounded(1).bg(color).loop("opacity", { from: 0.4, to: 1, period: 800 }))
        .child(`RACE CONTROL · ${text}`),
    ];
  }

  /** The main straight: asphalt, lit edges, racing lines, sectors, start line. */
  renderCircuit(t, byAddr, running) {
    const width = this.width;
    const g = this.geom();
    const half = TRACK_H / 2;
    const last = g.pts.length - 1;
    const idxAt = (x) => {
      const i = g.pts.findIndex((q) => q.x >= x);
      return i < 0 ? last : i;
    };
    // A line offset d from the centre line, between two sample indices:
    // every `step` samples through bends, sparse on the straights.
    const line = (d, i0 = 0, i1 = last, step = 3) => {
      const out = [];
      for (let i = i0; i < i1; i += step) {
        if (Math.abs(g.pts[i].phi) > 1e-4 || i % 30 < step || i === i0) out.push(g.off(g.pts[i], d));
      }
      out.push(g.off(g.pts[i1], d));
      return out.map((q) => [q.x, q.y]);
    };
    const paint = (path, color) => globalThis.window.paint_path(path, color).absolute().top(0).left(0).size_full();
    const fill = (pts) => PathBuilder.fill().add_polygon(pts, true).build();
    const stroke = (pts, w, dash) => {
      const b = PathBuilder.stroke(w);
      if (dash) b.dash_array(dash);
      return b.add_polygon(pts, false).build();
    };
    // The track surface only changes with the width, so its paths are built once.
    if (!g.surface) {
      const kerb = (pts, w, dash) => [[stroke(pts, w), "#d9dce3"], [stroke(pts, w, dash), "#c81e28"]];
      // Apex kerbs: wider, on the inside of each bend.
      const apex = g.bends.flatMap(({ i0, i1, side }) =>
        kerb(line(side * (half - 3.5), Math.max(0, i0 - 4), Math.min(last, i1 + 4), 2), 7, [7, 7]),
      );
      g.surface = [
        [fill([...line(half), ...line(-half).reverse()]), ASPHALT],
        ...kerb(line(half - KERB_W / 2), KERB_W, [11, 11]),
        ...kerb(line(-(half - KERB_W / 2)), KERB_W, [11, 11]),
        ...apex,
        ...LANES.map((y) => [stroke(line(g.mid - y), 1), PAINT]),
      ];
    }
    const surface = g.surface.map(([path, color]) => paint(path, color));
    const flagged = this.ev?.kind === "yellow" || (this.ev?.kind === "debris" && !this.ev.cleared) ? this.ev.sector : -1;
    const sector = (x, name, k) =>
      div()
        .absolute()
        .left(x)
        .top(this.trackY(x) - half + KERB_W)
        .h(TRACK_H - KERB_W * 2)
        .w(k === flagged ? 2 : 1)
        .bg(k === flagged ? "#facc15" : PAINT)
        .when(k === flagged, (el) => el.loop("opacity", { from: 0.25, to: 1, period: 700 }))
        .child(div().absolute().left(4).top(2).w(24).text_size(8).font_bold().italic().text_color("#ffffff30").child(name));
    const checker = v_flex()
      .absolute()
      .left(START_X)
      .top(this.trackY(START_X) - half + KERB_W)
      .w(6)
      .h(TRACK_H - KERB_W * 2)
      .overflow_hidden()
      .children(
        Array.from({ length: Math.ceil(TRACK_H / 3) }, (_, r) =>
          h_flex().children([0, 1].map((c) => div().w(3).h(3).bg((r + c) % 2 ? "#0b0b0d" : "#e5e7eb"))),
        ),
      );

    const now = Date.now();
    const ev = this.ev;
    const wet = this.rainK(now);
    const cars = [...this.sim.values()].flatMap((c) => {
      const dur = c.jump ? 0 : Math.round(TICK * 1.3);
      if (c.sc) {
        return [
          div()
            .id("car-__sc")
            .absolute()
            .left(c.x - PUCK / 2)
            .top(c.y - PUCK / 2)
            .size(PUCK)
            .transition("left", { duration: dur, easing: "linear" })
            .transition("top", { duration: dur, easing: "linear" })
            .tooltip("Safety car")
            .child(scPuck(PUCK)),
        ];
      }
      const a = byAddr.get(c.addr);
      if (!a) return [];
      // A spun car shudders where it stopped, in a cloud of tyre smoke.
      const shake = c.spin ? Math.sin(now / 35) * 2 : 0;
      const smoke = c.spin
        ? [0, 1, 2].map((k) => {
            const f = Math.min(1, (now - c.spin.t0) / EVENTS.spin.ms);
            const r = 10 + k * 4 + f * 14;
            return div()
              .absolute()
              .left(c.x - r / 2 + [-9, 6, -2][k])
              .top(c.y - r / 2 + [3, -4, 7][k])
              .size(r)
              .rounded_full()
              .bg("#d4d7dd")
              .opacity(0.32 * (1 - f * 0.7));
          })
        : [];
      // In the tow: streaks off its rear.
      const tow =
        now - (c.drs || 0) < 400 && !c.spin
          ? [-4, 3].map((dy, k) =>
              div()
                .id(`tow-${a.address}-${k}`)
                .absolute()
                .left(c.x - PUCK / 2 - 20)
                .top(c.y + dy)
                .w(16)
                .h(1)
                .bg("#ffffff")
                .opacity(0.4)
                .transition("left", { duration: dur, easing: "linear" })
                .transition("top", { duration: dur, easing: "linear" }),
            )
          : [];
      // In the wet the trail is spray: paler, bigger, longer.
      const spray = wet > 0.05
        ? TRAIL.map((d, k) => {
            const h = c.jump ? c : this.histAt(c, now - d.delay * 2 - 60);
            const r = d.size + 6 * wet;
            return div()
              .id(`spray-${a.address}-${k}`)
              .absolute()
              .left(h.x - r / 2)
              .top(h.y - r / 2)
              .transition("left", { duration: dur, easing: "linear" })
              .transition("top", { duration: dur, easing: "linear" })
              .size(r)
              .rounded_full()
              .bg("#c9d3e0")
              .opacity(d.opacity * 0.6 * wet);
          })
        : [];
      const trail = TRAIL.map((d, k) => {
        const h = c.jump ? c : this.histAt(c, now - d.delay);
        return div()
          .id(`trail-${a.address}-${k}`)
          .absolute()
          .left(h.x - d.size / 2)
          .top(h.y - d.size / 2)
          .transition("left", { duration: dur, easing: "linear" })
          .transition("top", { duration: dur, easing: "linear" })
          .size(d.size)
          .rounded_full()
          .bg(teamColor(a))
          .opacity(d.opacity);
      });
      const head = div()
        .id(`car-${a.address}`)
        .absolute()
        .left(c.x - PUCK / 2 + shake)
        .top(c.y - PUCK / 2)
        .size(PUCK)
        .transition("left", { duration: c.spin ? 0 : dur, easing: "linear" })
        .transition("top", { duration: dur, easing: "linear" })
        .cursor_pointer()
        .tooltip(`#${carNumber(a)} ${code(a)} · ${label(a)} · lap ${lapOf(a, this.now)} · ${money(this.costs[a.address])}`)
        .on_click(() => focusAgent(a))
        .child(puck(a, PUCK));
      return [...spray.reverse(), ...trail.reverse(), ...tow, ...smoke, head];
    });

    return div()
      .id("circuit")
      .absolute()
      .left(0)
      .top(0)
      .w_full()
      .h(KINK + TRACK_H)
      .overflow_hidden()
      .children(surface)
      .children(this.ev?.kind === "yellow" ? [this.yellowTint(line, fill, paint)] : [])
      .child(sector(START_X + 7, "S1", 0))
      .child(sector(Math.round(width / 3), "S2", 1))
      .child(sector(Math.round((width * 2) / 3), "S3", 2))
      .children(this.renderDebris())
      .child(checker)
      .children(cars)
      .children(this.ev?.kind === "debris" && this.ev.m ? [this.renderMarshal()] : [])
      .when(running === 0 && this.sim.size === 0, (el) =>
        el.child(
          // On the track, just past the start line and the S1 mark.
          h_flex()
            .absolute()
            .top(this.trackY(START_X) - half)
            .left(START_X + 40)
            .h(TRACK_H)
            .items_center()
            .gap(8)
            .text_size(10)
            .font_bold()
            .italic()
            .text_color("#ffffff55")
            .child(svg(`${ASSETS}/lights.svg`).w(44).h(9).text_color("#e1222b").loop("opacity", { from: 0.35, to: 1, period: 1600 }))
            .child("TRACK CLEAR · WAITING FOR LIGHTS OUT"),
        ),
      );
  }

  /** Slip roads joining each zone road to the track: entry left, exit right.
   *  Each one cuts through the kerb on its side of the track. */
  renderRamps() {
    const half = TRACK_H / 2;
    const ramp = (id, left, z) => {
      const ty = Math.min(this.trackY(left), this.trackY(left + RAMP_W));
      const top = z.above ? z.top + z.h - 1 : ty + half - KERB_W - 1;
      const bottom = z.above ? ty - half + KERB_W + 1 : z.top + 1;
      return div()
        .id(id)
        .absolute()
        .left(left)
        .top(top)
        .w(RAMP_W)
        .h(bottom - top)
        .bg(ASPHALT)
        .border_l(1)
        .border_r(1)
        .border_color(EDGE_LINE);
    };
    return ZONE_KINDS.flatMap((kind) => {
      const z = this.road(kind);
      return [ramp(`${kind}-entry`, z.left, z), ramp(`${kind}-exit`, z.right - RAMP_W, z)];
    });
  }

  /** A zone road: edge line, driving lane, divider, a row of bays. */
  renderRoad(kind, list, t) {
    const color = kind === "idle" ? t.idle : kind === "blocked" ? t.blocked : t.done;
    const z = this.road(kind);
    const top = z.top;
    const lefts = this.bayLefts(kind, list.length);
    const count = lefts.length;
    const bayLeft = (i) => lefts[i];
    const bayY = () => z.bayY - top;

    const dashes = h_flex()
      .absolute()
      .left(0)
      .top(z.divY - top)
      .w_full()
      .h(1)
      .overflow_hidden()
      .gap(6)
      .children(Array.from({ length: Math.ceil(z.w / 12) + 1 }, () => div().flex_none().w(6).h(1).bg("#ffffff26")));
    // The edge facing the track, except across the slip-road mouths.
    const edge = div()
      .absolute()
      .left(RAMP_W)
      .w(z.w - RAMP_W * 2)
      .top(z.above ? z.h - 1 : 0)
      .h(1)
      .bg(EDGE_LINE);

    // Empty bays: painted outlines, so arriving cars have somewhere to go.
    const empty = Array.from({ length: count }, (_, i) =>
      div()
        .absolute()
        .left(bayLeft(i))
        .top(bayY(i))
        .size(SLOT)
        .rounded(6)
        .border(1)
        .border_color(kind === "idle" ? "#ffffff1a" : `${color}40`),
    );

    const occupied = list.map((a, i) => {
      const arriving = this.ghosts.has(a.address) || this.sim.has(a.address);
      const s = kind === "idle" ? PARK_PUCK : ROAD_PUCK;
      const tip =
        kind === "idle"
          ? `#${carNumber(a)} ${code(a)} · ${label(a)} · ${a.space_name}`
          : `#${carNumber(a)} ${label(a)} · ${a.space_name}${kind === "blocked" ? " · needs you" : ""}`;
      return div()
        .id(`bay-${a.address}`)
        .absolute()
        .left(bayLeft(i))
        .top(bayY(i))
        .size(SLOT)
        .rounded(6)
        .border(1)
        .border_color(kind === "idle" ? "#ffffff26" : color)
        .when(kind !== "idle", (el) => el.bg(`${color}14`))
        .cursor_pointer()
        .hover((el) => el.bg("#ffffff12"))
        .tooltip(tip)
        .on_click(() => focusAgent(a))
        .flex()
        .items_center()
        .justify_center()
        .child(
          div()
            .relative()
            .size(s)
            .opacity(arriving ? 0 : 1)
            .transition("opacity", { duration: arriving ? 0 : 200 })
            .child(puck(a, s, kind === "idle"))
            .when(kind === "blocked", (el) =>
              el.child(
                div()
                  .absolute()
                  .left(-4)
                  .top(-4)
                  .size(s + 8)
                  .rounded_full()
                  .border(2)
                  .border_color(color)
                  .loop("opacity", { from: 0.15, to: 0.9, period: 900 }),
              ),
            ),
        )
        .when(kind === "done", (el) =>
          el.child(
            // Finishing position, tucked in the spot's corner (no room under it).
            div()
              .absolute()
              .left(SLOT - 14)
              .top(SLOT - 11)
              .px(2)
              .rounded(3)
              .bg(color)
              .text_size(7)
              .font_bold()
              .italic()
              .text_color("#0b0b0d")
              .child(`P${i + 1}`),
          ),
        );
    });

    return div()
      .id(`zone-${kind}`)
      .absolute()
      .left(z.left)
      .top(top)
      .w(z.w)
      .h(z.h)
      .bg(ASPHALT)
      .when(z.above, (el) => el.rounded_t(6))
      .when(!z.above, (el) => el.rounded_b(6))
      .overflow_hidden()
      .child(dashes)
      .child(edge)
      .child(
        h_flex()
          .absolute()
          .top(z.titleY - top)
          .right(RAMP_W + 8)
          .gap(5)
          .items_center()
          .text_size(9)
          .font_bold()
          .italic()
          .text_color("#ffffff59")
          .child(div().size(6).rounded_full().bg(color))
          .child(ZONE_TITLE[kind])
          .child(div().font_normal().child(String(list.length))),
      )
      .children(empty)
      .children(occupied);
  }

  renderTrack() {
    const t = theme();
    const zoom = Number(settings().zoom) || 1;
    // A car whose status just changed stays where it was drawn until watchMoves
    // (every 200ms) starts its drive; otherwise it would flash at its new spot first.
    const seen = new Map((this.prev || []).map((a) => [a.address, a.status]));
    const all = order(
      agents().map((a) => {
        const was = seen.get(a.address);
        return was && was !== a.status && !this.ghosts.has(a.address) ? { ...a, status: was } : a;
      }),
    );
    const byAddr = new Map(all.map((a) => [a.address, a]));
    const running = all.filter((a) => a.status === "working").length;

    return div()
      .id("root")
      .relative()
      .overflow_hidden()
      .size_full()
      .bg(t.canvas)
      .on_size_change((size, cx) => {
        const w = Math.round(size.width / zoom);
        const h = Math.round(size.height / zoom);
        if (Math.abs(w - this.width) > 4 || Math.abs(h - this.height) > 4) {
          this.width = w;
          this.height = h;
          cx.notify();
        }
      })
      .child(this.renderCircuit(t, byAddr, running))
      .children(this.renderRamps())
      .children(ZONE_KINDS.map((kind) => this.renderRoad(kind, all.filter((a) => zoneOf(a.status) === kind), t)))
      .children(this.renderGhosts())
      .children(this.renderRaceControl(byAddr))
      .children(this.renderRain());
  }
}
