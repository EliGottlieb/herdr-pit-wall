// Pit Wall: agents as race cars.
// props.view "tower" draws the timing tower (sidebar); anything else draws the
// track strip: working agents lap the circuit, blocked ones wait in the pit
// lane, finished ones stand on the podium, idle ones wait in the garage.

import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, props, run, setAgentOrder, settings, theme, window } from "herdr";

const ASSETS = "mods/pit-wall/assets";
const TEAM = ["#ff2d3a", "#ff8a00", "#2dd4bf", "#3b82f6", "#a855f7", "#f472b6", "#22c55e", "#facc15"];
const RANK = { blocked: 0, done: 1, working: 2, idle: 3, unknown: 4 };

const LAP_MS = 6500; // one crossing of the track
const GAP_MS = 750; // spacing between cars in the train
const CAR_W = 84;
const CAR_H = 25;
const LANE_H = 64;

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

function lapOf(a, now) {
  if (!a.since) return 1;
  return Math.max(1, Math.floor((now - a.since) / 60000) + 1);
}

const focusAgent = (a) => run("pane.focus", { pane: a.pane });

/** A side-view car in team colours. */
function car(a, w, t) {
  const h = Math.round((w * 36) / 120);
  const layer = (name, color) => svg(`${ASSETS}/${name}.svg`).absolute().top(0).left(0).w(w).h(h).text_color(color);
  return div()
    .relative()
    .flex_none()
    .w(w)
    .h(h)
    .child(layer("car-body", teamColor(a)))
    .child(layer("car-helmet", tyre(a).color))
    .child(layer("car-wheels", "#0b0b0d"));
}

export default class PitWall extends View {
  init(_props, cx) {
    this.view = props()?.view === "tower" ? "tower" : "track";
    this.now = Date.now();
    this.width = 800;
    this.phase = "reset";
    this.grid = []; // addresses on track this lap

    // Lap clock for the tower's "LAP n" (data, once a minute is plenty).
    cx.timer.every(30000, (cx) => {
      this.now = Date.now();
      cx.notify();
    });

    if (this.view === "track") this.scheduleLap(cx, 200);
  }

  /** One lap: snap the field behind the start line, then release it. */
  scheduleLap(cx, ms) {
    cx.timer.after(ms, (cx) => {
      const running = order(agents().filter((a) => a.status === "working"));
      if (running.length === 0 || window()?.visible === false) {
        if (this.grid.length) {
          this.grid = [];
          cx.notify();
        }
        this.scheduleLap(cx, 2000);
        return;
      }
      this.grid = running.map((a) => a.address);
      this.phase = "reset";
      cx.notify();
      cx.timer.after(60, (cx) => {
        this.phase = "drive";
        cx.notify();
      });
      this.scheduleLap(cx, LAP_MS + GAP_MS * Math.min(this.grid.length, 8) + 400);
    });
  }

  render() {
    return this.view === "tower" ? this.renderTower() : this.renderTrack();
  }

  // ---------- Timing tower ----------

  renderTower() {
    const t = theme();
    const list = order(agents());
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

  // ---------- Track ----------

  renderTrack() {
    const t = theme();
    const zoom = Number(settings().zoom) || 1;
    const all = order(agents());
    const byAddr = new Map(all.map((a) => [a.address, a]));
    const onTrack = this.grid.map((ad) => byAddr.get(ad)).filter((a) => a && a.status === "working");
    const width = this.width;

    // Kerbs: alternating red/white blocks along both edges.
    const kerb = (id) =>
      h_flex()
        .id(id)
        .flex_none()
        .h(6)
        .w_full()
        .overflow_hidden()
        .children(
          Array.from({ length: Math.ceil(width / 22) + 1 }, (_, i) =>
            div().flex_none().w(22).h(6).bg(i % 2 ? "#f2f2f2" : "#e1222b"),
          ),
        );

    const dashes = h_flex()
      .absolute()
      .left(0)
      .top(LANE_H / 2 - 1)
      .w_full()
      .h(2)
      .overflow_hidden()
      .gap(18)
      .children(Array.from({ length: Math.ceil(width / 42) + 1 }, () => div().flex_none().w(24).h(2).bg("#ffffff22")));

    // Start/finish line: a checkered band near the left.
    const startLine = v_flex()
      .absolute()
      .left(90)
      .top(0)
      .w(8)
      .h(LANE_H - 12)
      .overflow_hidden()
      .children(
        Array.from({ length: 13 }, (_, r) =>
          h_flex().children([0, 1].map((c) => div().w(4).h(4).bg((r + c) % 2 ? "#111111" : "#f2f2f2"))),
        ),
      );

    const cars = onTrack.map((a, i) => {
      const drive = this.phase === "drive";
      const left = drive ? width + 20 : -CAR_W - 20;
      const top = 4 + (i % 2) * 22;
      return div()
        .id(`car-${a.address}`)
        .absolute()
        .top(top)
        .left(left)
        .transition("left", {
          duration: drive ? LAP_MS : 0,
          delay: drive ? GAP_MS * Math.min(i, 8) : 0,
          easing: "ease-in-out",
        })
        .cursor_pointer()
        .tooltip(`#${carNumber(a)} ${code(a)} · ${label(a)} · lap ${lapOf(a, this.now)}`)
        .on_click(() => focusAgent(a))
        .child(car(a, CAR_W, t));
    });

    const running = all.filter((a) => a.status === "working").length;
    const asphalt = div()
      .id("asphalt")
      .relative()
      .w_full()
      .h(LANE_H - 12)
      .bg("#26282d")
      .overflow_hidden()
      .child(dashes)
      .child(startLine)
      .children(cars)
      .when(running === 0, (el) =>
        el.child(
          h_flex()
            .absolute()
            .top(0)
            .left(0)
            .size_full()
            .justify_center()
            .items_center()
            .gap(8)
            .text_size(11)
            .font_bold()
            .italic()
            .text_color("#ffffff66")
            .child(svg(`${ASSETS}/lights.svg`).w(50).h(10).text_color("#e1222b").loop("opacity", { from: 0.35, to: 1, period: 1600 }))
            .child("TRACK CLEAR · WAITING FOR LIGHTS OUT"),
        ),
      );

    const lane = v_flex().flex_none().w_full().child(kerb("kerb-top")).child(asphalt).child(kerb("kerb-bottom"));

    const zones = h_flex()
      .flex_1()
      .min_h(0)
      .gap(8)
      .px(10)
      .py(8)
      .child(this.zone("GARAGE", all.filter((a) => a.status === "idle" || a.status === "unknown"), t, t.idle, "idle"))
      .child(this.zone("PIT LANE", all.filter((a) => a.status === "blocked"), t, t.blocked, "blocked"))
      .child(this.zone("PODIUM", all.filter((a) => a.status === "done"), t, t.done, "done"));

    return v_flex()
      .id("root")
      .size_full()
      .bg(t.canvas)
      .on_size_change((size, cx) => {
        const w = Math.round(size.width / zoom);
        if (Math.abs(w - this.width) > 4) {
          this.width = w;
          cx.notify();
        }
      })
      .child(lane)
      .child(zones);
  }

  zone(title, list, t, color, kind) {
    const chip = (a) => {
      const extra =
        kind === "blocked"
          ? div()
              .text_size(9)
              .font_bold()
              .text_color(color)
              .child("BOX BOX")
              .loop("opacity", { from: 0.35, to: 1, period: 900 })
          : kind === "done"
            ? svg(`${ASSETS}/flag.svg`).size(12).text_color(color).loop("left", { from: 0, to: 2, period: 700 })
            : null;
      return h_flex()
        .id(`chip-${a.address}`)
        .flex_none()
        .gap(6)
        .px(6)
        .py(3)
        .items_center()
        .rounded(5)
        .bg(t.surface)
        .border(1)
        .border_color(kind === "blocked" ? color : t.border)
        .cursor_pointer()
        .hover((el) => el.bg(t.hover))
        .tooltip(`#${carNumber(a)} ${label(a)} · ${a.space_name}`)
        .on_click(() => focusAgent(a))
        .child(car(a, 44, t))
        .child(div().text_size(11).font_bold().italic().text_color(t.foreground).child(code(a)))
        .when(extra !== null, (el) => el.child(extra));
    };

    return v_flex()
      .id(`zone-${kind}`)
      .flex_1()
      .min_w(0)
      .gap(6)
      .p(8)
      .rounded(6)
      .bg(t.chrome)
      .border(1)
      .border_color(t.border)
      .child(
        h_flex()
          .gap(6)
          .items_center()
          .child(div().w(8).h(8).rounded(2).bg(color))
          .child(div().text_size(10).font_bold().italic().text_color(t.muted).child(title))
          .child(div().text_size(10).text_color(t.dim).child(String(list.length))),
      )
      .child(
        list.length === 0
          ? div().text_size(10).text_color(t.dim).child("—")
          : h_flex().id(`zone-cars-${kind}`).flex_wrap().gap(6).overflow_y_scrollbar().children(list.map(chip)),
      );
  }
}
