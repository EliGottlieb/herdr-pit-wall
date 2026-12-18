# Pit Wall

A motorsport pit wall around your terminals. Every agent is a race car, seen from above: working agents race laps of a kerbed circuit with a Monza-style chicane, agents that need you pull into the Pit Lane, finished ones park on the Podium, and idle ones back into the Garage. Cars overtake, follow, queue through the chicane and get faster the more their agent has spent, and now and then race control throws a safety car, a spin, a yellow flag, debris or rain at them. A Live Timing tower in the sidebar ranks every agent with a position, team colour, three-letter driver code, tyre compound and lap count. Carbon-black theme with a racing-red accent. All art is original; no official series logos, liveries or fonts.

![Pit Wall](preview.png)

## What you see

The `pit-wall` layout keeps Herdr's usual window: 268 px sidebar (brand bar, Spaces, footer), 42 px tab bar, the active tab's panes and the optional Files/Changes panel, and the 28 px status bar. Two blocks change:

1. **Track** (140 px tall, min 136, max 260), between the tab bar and the panes, drawn on `canvas`.
   - **Circuit**: a 56 px band of asphalt `#16171b` with 5 px red/white kerbs (`#c81e28` dashes on `#d9dce3`) along both edges and two faint racing-line guides. It enters high on the left, drops about 65 px through a hard right-left in the middle (two 80° arcs of radius 30 joined by a short diagonal, with wider apex kerbs on the inside of each corner), and carries on low to the right edge. A chequered start line sits 70 px from the left; faint S1/S2/S3 marks split the lap into thirds.
   - **Cars**: 22 px round pucks in the agent's team colour, ringed in its tyre colour, with the driver code in the middle, so they read the same heading any way. Each leaves a short fading trail.
   - **Zones** are side roads off the track, each with an entry slip road at its left end and an exit at its right, cut through the kerb. The **Garage** (idle and unknown) hangs under the high straight, left of the chicane: a lane, a dashed divider and a row of 30 px bays where cars sit backed in. The **Pit Lane** (blocked) and **Podium** (done) sit side by side above the low straight, right of the chicane: the lane runs along the track and the boxes sit above it. Pit boxes are outlined in `blocked` and a parked car gets a pulsing ring; Podium spots are outlined in `done` and carry a P1, P2, … badge in the corner. Each zone has a title and a count.
   - With no working agents the track shows five red start lights pulsing and "TRACK CLEAR · WAITING FOR LIGHTS OUT" just past the start line.
   - **Race control**: while an event is running, a flashing flag and "RACE CONTROL · …" sit under the low straight.
2. **Live Timing tower**, in place of the shipped `agents` block (weight 2 against Spaces' 1).
   - A 30 px `accent` header: "LIVE TIMING" in 12 px bold italic, and "N CARS" (or "N BOX" while any agent is blocked) on the right.
   - One 30 px row per agent with a 1 px `border` underline: a 26 px position cell (`raised` for P1–P3), a 3 × 18 px team-colour bar, the 12 px bold italic driver code, the dimmed name (truncated), a 14 px tyre ring with its letter, and a 52 px status: green **LAP n**, a pulsing yellow **BOX** pill, a purple chequered **FIN**, or dim **GARAGE**. The focused agent's row is `selected`.

Theme `pit-wall`: background `#101114`, canvas `#0a0b0d`, chrome `#15161a`, surface `#1a1c21`, border `#2a2d34`, accent and solid `#ff2d3a`; working `#3ddc84` (green), blocked `#ffd60a` (yellow flag), done `#b388ff` (purple, "fastest lap"), idle `#8a8f9a`.

## How it behaves

- **Status sets the place.** `working` races on the track, `blocked` goes to the Pit Lane, `done` to the Podium, and `idle`/`unknown` to the Garage. `done` turns `idle` once you look at the agent, so Podium cars drive round to the Garage after you've seen them.
- **Getting there.** Nothing teleports. A car whose status changes keeps lapping until it reaches its zone's entry slip road, moves to that side of the track, brakes, turns in, drives down the lane and parks: backing into a Garage bay, nose-first into a pit box or Podium spot. Leaving, it pulls out, drives to the exit slip road, waits there for a gap in traffic and merges. A newly working agent rolls in from the left.
- **Racing.** Every 80 ms each car on track moves on by simple physics: corner speed from the curvature of its line (`v = √(grip × radius)`), hard braking, and acceleration that fades as speed builds, so cars brake for the chicane and power out of it. Each lap a car takes a fresh line, wandering across the straights and clipping both apexes. A faster car that catches a slower one pulls out and passes if the other side is clear, or tucks in behind; nobody passes in the right-left. A car being chased keeps to its side to leave room. Cars never overlap, and traffic really does cost lap time.
- **Speed is spend.** A car with $0 spent takes 6.5 s to cross; every $25 its Claude Code session has spent adds that base speed again, with no cap. Spend comes from `~/.claude/pit-wall-costs/<terminal>.json`, written by the optional status line wrapper in `extras/` (see Setup). Without it every car runs at base speed.
- **Race events.** One at a time, 2–4 minutes apart (the first after 1–2 minutes), and only while someone is racing:
  - **Safety car**: an orange SC car pulls out of the Pit Lane and merges. Everyone slows, lines up single file and stops overtaking. After about 30 s it comes in at the end of its lap, turning into the Pit Lane. Needs two or more cars on track.
  - **Spin**: the next car into the chicane runs wide onto the outside kerb, stops in a cloud of tyre smoke, and rejoins from rest; cars behind may pass it.
  - **Yellow flag**: a sector's mark flashes and its tarmac turns yellow for 10 s; cars there slow to 70% and hold position.
  - **Debris**: bits of carbon fibre land on a straight and that sector goes yellow. Cars slow and steer round them until an orange marshal runs out, picks them up and runs back.
  - **Rain**: a cold tint and shimmering streaks fade in for a minute or so. Grip drops, most in the chicane, and trails turn into long pale spray.
  - **Slipstream** isn't timed: a car close behind another on a straight shows white streaks off its rear and gets an 8% tow when it pulls out to pass.
- **Order.** The tower, and `setAgentOrder` (so `agent.next`/`agent.prev` follow it), list working agents first, the most recently started on top, then blocked, then finished and idle agents, the most recent finish first. Zone bays fill in race order: blocked, done, working, idle, longest in that state first.
- **Names.** The name is the pane name, else the terminal title, else a tab name that isn't just a number, else the space. The driver code is the first letters of its first three words, or its first three letters, upper-cased and padded with X. The car number is the last two digits of the terminal address.
- **Team colour** is a hash of the space id into eight colours (`#ff2d3a`, `#ff8a00`, `#2dd4bf`, `#3b82f6`, `#a855f7`, `#f472b6`, `#22c55e`, `#facc15`), so agents in one space share a team.
- **Tyres** show the program: S `#ff2d3a` for Claude Code, M `#ffd60a` for Codex, H `#e5e7eb` for anything else.
- **LAP n** is whole minutes since the agent started working, plus one, refreshed every 30 s.
- **Clicks.** Clicking a car, bay or tower row runs `pane.focus {pane}` for that agent. Track cars show the car number, name, lap and spend in a tooltip; bays show the number, name and space; tower rows show the name, space and program.
- **Option.** Settings > Look shows **Race track**, a switch that hides the track block.

## Setup (optional: speed from spend)

1. Copy `extras/pit-wall-cost.js` to `~/.claude/pit-wall-cost.js`.
2. In `~/.claude/settings.json`, put it in front of your status line, passing your current command (if any) as its argument:
   ```json
   "statusLine": { "type": "command", "command": "node ~/.claude/pit-wall-cost.js \"<your status line command>\"" }
   ```
   Your status line looks the same; with no command it shows the session cost. Each update writes `{usd, at}` to `~/.claude/pit-wall-costs/<HC_TERMINAL_ID>.json`, which the mod reads every 5 s.

## Built from

- `layouts/pit-wall.json`: the shipped workspace tree (`workspace-chrome` brand and footer, `spaces`, `tabs`, the `tab: "active"` block with `pane` headers, a `files`/`changes` stack, `workspace-status`), with `{ "mod": "pit-wall" }` as block `track` after `tabs` and `{ "mod": "pit-wall", "props": { "view": "tower" } }` as block `tower` in place of `agents`. Root `theme: "pit-wall"`, `title: "Pit Wall"`, `preview: "layouts/pit-wall.svg"`, and option `track` (switch, default on; `off` sets `track.hidden`).
- `mods/pit-wall/`: `mod.json` (`"place": "none"`), `main.js` (both views from one `View` class, chosen by `props().view`), and `assets/` (`flag`, the chequered flag beside FIN; `lights`, five start lights; both white shapes tinted with `svg(...).text_color(...)`; `car-*` are side-view car layers from the first version, no longer drawn).
- The circuit is one centre line built from pieces (straight, arc, diagonal) sampled every pixel. Asphalt, kerbs and apex kerbs are `PathBuilder` fills and strokes painted with `window.paint_path`, built once per width and reused.
- `herdr`: `agents`, `home` and `readTextFile` (spend files), `props`, `run` (`pane.focus`), `setAgentOrder`, `settings` (zoom, to turn `on_size_change` widths into layout px), `theme`, `window` (the simulation pauses while the window isn't visible).
- Motion is native: short linear `left`/`top` transitions between 80 ms simulation ticks, Bézier paths sampled into steps for slip roads and parking, `loop("opacity")` for start lights, BOX, flags and race control. Timers (`cx.timer.every`) only update data: the 80 ms simulation, a 200 ms status watch, 5 s spend reads and the 30 s lap counter. No `exec`, `fetch` or programs.
- `extras/pit-wall-cost.js`: the optional status line wrapper (Node, no dependencies).
- `themes/pit-wall.json`.

## Tuning

Constants at the top of `main.js`: `LAP_MS` and `USD_PER_BASE_SPEED` (speed and how spend scales it), `SIM` (look-ahead, following gap, how fast cars change lines, merge gap), `PHYS` (grip, braking, acceleration), `CHICANE` (shape), `EVENTS` (how often, how long, and `weights`; set one to 0 to turn that event off) and `DRS` (slipstream).

## Watch out

- **Keep renders cheap.** A render that runs long is interrupted ("This view could not be re-rendered"). Build paths once and cache them, sample straights sparsely, and look things up by binary search; never rebuild the circuit every frame.
- **Colour literals** must be `#rgb`, `#rrggbb` or `#rrggbbaa`; `#rgba` fails the whole render.
- **The track width comes from `on_size_change`**, in window px; divide by `settings().zoom`.
- **A transition only animates later changes.** New cars are drawn once with duration 0, then moved. Keep element ids stable (`car-<address>`, `bay-<address>`) or transitions restart every render.
- **Hold a changed status for one beat.** The status watch runs every 200 ms; until it has started a car's drive, draw the car at its old status, or it flashes at its new spot first.
- **`herdr-app check` renders only the track view** (no props). Check the tower by switching to the layout.
- **The tower replaces `agents`**, so sub-agent helpers aren't listed separately; they appear only if they report a status.
- **Laps are cosmetic.** Speed reflects spend, not how fast an agent works; LAP n is elapsed minutes.

## Done when

- `herdr-app check mods/pit-wall` passes, and `layout.switch {"name": "pit-wall"}` shows the track and the Live Timing tower with no errors in `herdr-app status`.
- A working agent's car laps continuously, braking into the chicane and accelerating out; with two or more, faster cars pass slower ones on the straights and queue behind them in the chicane.
- With no working agent, the start lights pulse and "TRACK CLEAR · WAITING FOR LIGHTS OUT" shows by the start line.
- An agent waiting on you drives into the Pit Lane and tops the tower's blocked group with a BOX pill; the header reads "1 BOX". When it starts working again it waits for a gap and merges.
- An agent that finishes parks on the Podium with a P badge and FIN, and drives round to the Garage after you look at it.
- Every few minutes of racing a race-control event plays out and clears.
- Clicking any car, bay or row focuses that agent's pane; Alt+↑/↓ follows tower order.
- Turning off **Race track** in Settings > Look hides the strip; turning it on brings it back.
