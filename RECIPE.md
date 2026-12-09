# Pit Wall

A motorsport pit wall around your terminals. Every agent is a race car: working agents lap a kerbed circuit above the panes, agents that need you pull into the Pit Lane with a flashing "BOX BOX", finished ones step onto the Podium under a chequered flag, and idle ones wait in the Garage. A Live Timing tower in the sidebar ranks every agent with a position, team colour, three-letter driver code, tyre compound and lap count. Carbon-black theme with a racing-red accent. All art is original; no official series logos, liveries or fonts.

![Pit Wall](preview.png)

## What you see

The `pit-wall` layout keeps Herdr's usual window: 268 px sidebar (brand bar, Spaces, footer), 42 px tab bar, the active tab's panes and the optional Files/Changes panel, and the 28 px status bar. Two blocks change:

1. **Track** (150 px tall, min 130, max 260), between the tab bar and the panes, drawn on `canvas`.
   - **Racing lane**, 64 px: a 6 px kerb row on each edge (22 px blocks alternating `#e1222b` and `#f2f2f2`), a 52 px asphalt strip `#26282d` with a dashed centre line (24 × 2 px dashes, 18 px apart, `#ffffff22`), and an 8 px checkered start/finish band (4 px squares) 90 px from the left.
   - **Cars**: 84 × 25 px side-view open-wheel cars made of three tinted SVG layers: body in the agent's team colour, helmet in its tyre colour, wheels `#0b0b0d`. They alternate between two lines, 4 px and 26 px from the asphalt's top.
   - With no working agents the lane shows five red start lights pulsing (opacity 0.35–1 over 1.6 s) and "TRACK CLEAR · WAITING FOR LIGHTS OUT" in 11 px bold italic `#ffffff66`.
   - **Zones**: three equal cards below the lane (8 px gaps, `chrome` fill, 1 px `border`, radius 6): **GARAGE** (idle and unknown, `idle` square), **PIT LANE** (blocked, `blocked` square) and **PODIUM** (done, `done` square). Each header is a bold italic 10 px title and a count. Agents show as chips: a 44 px car, the driver code and, in the Pit Lane, "BOX BOX" pulsing in `blocked` (0.35–1 over 0.9 s) with a `blocked` border; on the Podium, a chequered flag nudging 2 px side to side. An empty zone shows "—".
2. **Live Timing tower**, in place of the shipped `agents` block (weight 2 against Spaces' 1).
   - A 30 px `accent` header: "LIVE TIMING" in 12 px bold italic, and "N CARS" (or "N BOX" while any agent is blocked) on the right.
   - One 30 px row per agent with a 1 px `border` underline: a 26 px position cell (`raised` for P1–P3), a 3 × 18 px team-colour bar, the 12 px bold italic driver code, the dimmed name (truncated), a 14 px tyre ring with its letter, and a 52 px status: green **LAP n**, a pulsing yellow **BOX** pill, a purple chequered **FIN**, or dim **GARAGE**. The focused agent's row is `selected`.

Theme `pit-wall`: background `#101114`, canvas `#0a0b0d`, chrome `#15161a`, surface `#1a1c21`, border `#2a2d34`, accent and solid `#ff2d3a`; working `#3ddc84` (green), blocked `#ffd60a` (yellow flag), done `#b388ff` (purple, "fastest lap"), idle `#8a8f9a`.

## How it behaves

- **Status sets the place.** Herdr's agent status decides where a car is: `working` laps the track, `blocked` waits in the Pit Lane, `done` stands on the Podium, and `idle`/`unknown` sit in the Garage. `done` turns `idle` once you look at the agent, so Podium cars go back to the Garage after you've seen them.
- **Laps.** At the start of each lap every working agent is placed just left of the lane (no transition), then released 60 ms later to the far right with a 6.5 s ease-in-out `left` transition. Each car is delayed 0.75 s more than the one ahead (at most 8 delays), so they run as a staggered field. The next lap starts when the slowest car has finished. An agent that starts working joins at the next lap; the tower shows it at once.
- **Order** (tower, chips and `setAgentOrder`, so `agent.next`/`agent.prev` follow it): blocked, then done, then working, then idle; within a status, the longest in that state first (`since`).
- **Names.** The name is the pane name, else the terminal title, else a tab name that isn't just a number, else the space. The driver code is the first letters of its first three words, or its first three letters, upper-cased and padded with X. The car number is the last two digits of the terminal address.
- **Team colour** is a hash of the space id into eight colours (`#ff2d3a`, `#ff8a00`, `#2dd4bf`, `#3b82f6`, `#a855f7`, `#f472b6`, `#22c55e`, `#facc15`), so agents in one space share a team.
- **Tyres** show the program: S `#ff2d3a` for Claude Code, M `#ffd60a` for Codex, H `#e5e7eb` for anything else.
- **LAP n** is whole minutes since the agent started working, plus one, refreshed every 30 s.
- **Clicks.** Clicking a car, chip or tower row runs `pane.focus {pane}` for that agent. Track cars and zone chips have a tooltip with the car number and name; tower rows show the name, space and program.
- **Option.** Settings > Look shows **Race track**, a switch that hides the track block.

## Built from

- `layouts/pit-wall.json`: the shipped workspace tree (`workspace-chrome` brand and footer, `spaces`, `tabs`, the `tab: "active"` block with `pane` headers, a `files`/`changes` stack, `workspace-status`), with `{ "mod": "pit-wall" }` as block `track` after `tabs` and `{ "mod": "pit-wall", "props": { "view": "tower" } }` as block `tower` in place of `agents`. Root `theme: "pit-wall"`, `title: "Pit Wall"`, `preview: "layouts/pit-wall.svg"`, and option `track` (switch, default on; `off` sets `track.hidden`).
- `mods/pit-wall/`: `mod.json` (`"place": "none"`), `main.js` (both views from one `View` class, chosen by `props().view`), and `assets/` (`car-body`, `car-helmet`, `car-wheels`: three 120 × 36 layers that line up; `flag`, a 16 px chequered flag; `lights`, five start lights). All are white shapes tinted with `svg(...).text_color(...)`.
- `herdr`: `agents`, `props`, `run` (`pane.focus`), `setAgentOrder`, `settings` (zoom, to turn `on_size_change` widths into layout px), `theme`, `window` (laps stop while the window isn't visible).
- Motion is native: `transition("left")` for laps, `loop("opacity")` for start lights and BOX, `loop("left")` for the flag. Timers: `cx.timer.after` for lap starts (every 2 s while the track is empty) and `cx.timer.every(30000)` for the lap counter. No `exec`, `fetch`, file access or programs.
- `themes/pit-wall.json`.

## Watch out

- **The track width comes from `on_size_change`**, in window px; divide by `settings().zoom`, or cars stop short of (or past) the edge at other zoom levels.
- **A transition only animates later changes.** A car first drawn mid-lap would appear at the finish, so only agents captured at the lap start are drawn on the track; they snap back with duration 0 before being released.
- **Keep the car id stable** (`car-<address>`) or the transition restarts every render.
- **`herdr-app check` renders only the track view** (no props). Check the tower by switching to the layout.
- **The tower replaces `agents`**, so sub-agent helpers aren't listed separately; they appear only if they report a status.
- **Laps are cosmetic.** A 6.5 s crossing has nothing to do with how fast an agent works; LAP n is elapsed minutes.

## Done when

- `herdr-app check mods/pit-wall` passes, and `layout.switch {"name": "pit-wall"}` shows the track and the Live Timing tower with no errors in `herdr-app status`.
- A working agent's car crosses the track every lap and its tower row shows LAP n; with two or more, they run staggered.
- With no working agent, the start lights pulse and the lane reads "TRACK CLEAR · WAITING FOR LIGHTS OUT".
- An agent waiting on you appears in the Pit Lane with BOX BOX and tops the tower with a BOX pill; the header reads "1 BOX".
- An agent that finishes while you're elsewhere appears on the Podium with a flag and FIN, and moves to the Garage after you look at it.
- Clicking any car, chip or row focuses that agent's pane; Alt+↑/↓ follows tower order.
- Turning off **Race track** in Settings > Look hides the strip; turning it on brings it back.
