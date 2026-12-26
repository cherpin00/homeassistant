import { SbCard, esc, icon } from "../base.js";
import { dimmable, dragLevel } from "../brightness.js";
import { lightsHeadline } from "../headlines.js";
import { floorplan, planSpot, roomForArea } from "../floorplan.js";

// type: custom:stonebridge-lights
// config: floors: [{name, all?, lights: [{entity, name, icon?, fan?, room?, spot?, at?}]}],
//   scenes: [{entity, name, icon}], plan: false to hide the floor plan
// A light shows on the floor plan in the room of its Home Assistant area (an
// explicit `room`, see floorplan.js, overrides that); one with a `spot` or
// `at: [x, y]` is a marker outside. Tapping either switches it.
// Tap a tile to switch a light; slide it sideways to set its brightness.
// A light's optional `fan` (switch) is a badge in its room and a button in the Fans row.
// A floor with `all: false` is left out of the All on / All off buttons.
class StonebridgeLights extends SbCard {
  constructor() {
    super();
    this._sent = {}; // entity -> level just set, shown until the light reports it
    this.shadowRoot.addEventListener("pointerdown", (ev) => this._press(ev));
    this._onMove = (ev) => this._move(ev);
    this._onEnd = (ev) => this._end(ev);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    clearTimeout(this._sentTimer);
    this._stopDrag();
  }

  // A re-render replaces the tile under the finger, so hold it until release.
  _render() { if (!this._drag) super._render(); }

  // The click that follows a slide must not also toggle the light.
  _onClick(ev) { if (Date.now() - (this._slidAt ?? 0) > 300) super._onClick(ev); }

  _press(ev) {
    const el = ev.composedPath().find((n) => n.dataset?.dim);
    if (!el || this._drag || !ev.isPrimary || ev.button !== 0) return;
    const start = this.level(el.dataset.dim);
    this._drag = { el, id: el.dataset.dim, pointer: ev.pointerId, x: ev.clientX, y: ev.clientY, start, level: start, sliding: false };
    window.addEventListener("pointermove", this._onMove);
    window.addEventListener("pointerup", this._onEnd);
    window.addEventListener("pointercancel", this._onEnd);
  }

  _move(ev) {
    const d = this._drag;
    if (ev.pointerId !== d?.pointer) return;
    const dx = ev.clientX - d.x;
    if (!d.sliding) {
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(ev.clientY - d.y)) return;
      d.sliding = true;
      d.x = ev.clientX; // start from here, so the level does not jump by the threshold
      d.el.classList.add("sliding", "on");
      try { this.setPointerCapture(d.pointer); } catch { /* pointer already gone */ }
    }
    d.level = dragLevel(d.start, ev.clientX - d.x, d.el.offsetWidth);
    d.el.style.setProperty("--level", `${d.level}%`);
    d.el.querySelector("small").textContent = `${d.level}%`;
  }

  _end(ev) {
    const d = this._drag;
    if (ev.pointerId !== d?.pointer) return;
    this._stopDrag();
    if (d.sliding) {
      this._slidAt = Date.now();
      // pointercancel means the browser took the gesture over (e.g. to scroll).
      if (ev.type === "pointerup") this.setLevel(d.id, d.level);
      this._render();
    } else {
      // Leave the tile in place for its click, which on touch comes a little
      // after the release; then catch up on held updates.
      setTimeout(() => this._render(), 350);
    }
  }

  _stopDrag() {
    this._drag = null;
    window.removeEventListener("pointermove", this._onMove);
    window.removeEventListener("pointerup", this._onEnd);
    window.removeEventListener("pointercancel", this._onEnd);
  }

  // Sent once, on release: a stream of values would flood the Z-Wave network.
  // Dimmers report in-between values while they ramp, so show the target meanwhile.
  setLevel(id, level) {
    const sent = this._sent[id] = { level, until: Date.now() + 5000 };
    clearTimeout(this._sentTimer);
    this._sentTimer = setTimeout(() => this._render(), 5050);
    this.call("light", "turn_on", { entity_id: id, brightness_pct: level })?.catch(() => {
      if (this._sent[id] === sent) delete this._sent[id];
      this._render();
    });
  }

  // Current level in percent, 0 when off. A light with no brightness counts as 100.
  level(id) {
    const now = this.on(id) ? Math.max(1, Math.round(((this.attr(id, "brightness") ?? 255) / 255) * 100)) : 0;
    const sent = this._sent[id];
    if (sent && Date.now() < sent.until && Math.abs(now - sent.level) > 1) return sent.level;
    delete this._sent[id];
    return now;
  }

  entities() {
    const c = this.config;
    return [...(c.floors ?? []).flatMap((f) => f.lights.flatMap((l) => [l.entity, l.fan])), ...(c.scenes ?? []).map((s) => s.entity)];
  }

  all() {
    return (this.config.floors ?? []).flatMap((f) => f.lights.map((l) => ({
      ...l, floor: f.name, on: this.on(l.entity) == null ? null : this.level(l.entity) > 0,
      room: l.room ?? (l.spot || l.at ? null : roomForArea(this.areaOf(l.entity))),
    })));
  }

  render() {
    const c = this.config;
    const lights = this.all();
    const head = lightsHeadline(lights);

    return `
    <div class="stack">
      <div class="card">
        <div class="eyebrow">Lights</div>
        <div class="headline">${esc(head.text)}</div>
        ${head.sub ? `<div class="sub">${esc(head.sub)}</div>` : ""}
      </div>
      ${this.plan(lights)}
      <div class="grid g4">
        ${(c.scenes ?? []).map((s) => `<button class="round" data-action="scene:${esc(s.entity)}"><span class="btn">${icon(s.icon ?? "mdi:palette")}</span><span>${esc(s.name)}</span></button>`).join("")}
        <button class="round" data-action="all_on"><span class="btn">${icon("mdi:lightbulb-on")}</span><span>All on</span></button>
        <button class="round" data-action="all_off"><span class="btn">${icon("mdi:lightbulb-off")}</span><span>All off</span></button>
      </div>
      ${this.fans(lights)}
      ${(c.floors ?? []).map((f, i) => `
        <div class="section">${esc(f.name)}${i === 0 ? `<span class="hint">Tap to switch, slide to dim</span>` : ""}</div>
        <div class="grid g2">${f.lights.map((l) => this.tile(l)).join("")}</div>`).join("")}
    </div>`;
  }

  byRoom(lights) {
    const rooms = {};
    for (const l of lights) if (l.room) (rooms[l.room] ??= []).push(l);
    return rooms;
  }

  plan(lights) {
    if (this.config.plan === false) return "";
    const rooms = Object.fromEntries(Object.entries(this.byRoom(lights)).map(([id, ls]) => {
      const on = ls.filter((l) => l.on);
      const level = Math.max(0, ...on.map((l) => this.level(l.entity) / 100));
      return [id, {
        cls: on.length ? (level < 0.5 ? "lit dim" : "lit") : ls.every((l) => l.on == null) ? "dead" : "",
        label: ls.length === 1 ? ls[0].name : undefined, level, action: `room:${id}`,
        badges: ls.filter((l) => l.fan).map((l) => ({ icon: "mdi:fan", cls: this.on(l.fan) ? "on" : "", action: `fan:${l.fan}` })),
      }];
    }));
    const markers = lights.filter((l) => !l.room).map((l) => ({
      at: planSpot(l), icon: l.icon ?? "mdi:lightbulb", cls: l.on ? "lit" : "", action: `toggle:${l.entity}`,
    })).filter((m) => m.at);
    if (!Object.keys(rooms).length && !markers.length) return "";
    return `<div class="card navy" style="padding:10px">${floorplan({ rooms, markers })}</div>`;
  }

  fans(lights) {
    const fans = lights.filter((l) => l.fan);
    if (!fans.length) return "";
    return `
      <div class="section">Fans</div>
      <div class="grid g3">${fans.map((l) => {
        const on = this.on(l.fan);
        return `<button class="fan ${on ? "on" : ""} ${on == null ? "muted" : ""}" data-action="fan:${esc(l.fan)}">${icon("mdi:fan")}<span>${esc(l.name)}</span></button>`;
      }).join("")}</div>`;
  }

  tile(l) {
    const dim = dimmable(this.obj(l.entity));
    const level = this.level(l.entity);
    const on = this.on(l.entity) == null ? null : level > 0;
    const state = on == null ? "Unavailable" : !on ? "Off" : dim ? `${level}%` : "On";
    return `
      <button class="light ${dim ? "dim" : ""} ${on ? "on" : ""} ${on == null ? "muted" : ""}"
        ${dim ? `data-dim="${esc(l.entity)}" style="--level:${level}%"` : ""} data-action="toggle:${esc(l.entity)}">
        <span class="top">${icon(l.icon ?? "mdi:lightbulb")}<small>${esc(state)}</small></span>
        <b>${esc(l.name)}</b>
      </button>`;
  }

  handle(action) {
    this._sent = {}; // a tap overrides any level still settling
    const [verb, id] = [action.split(":")[0], action.slice(action.indexOf(":") + 1)];
    const ids = (this.config.floors ?? []).filter((f) => f.all !== false).flatMap((f) => f.lights.map((l) => l.entity));
    switch (verb) {
      case "room": {
        // One tap for the whole room: off if anything is on, otherwise on.
        const ls = this.byRoom(this.all())[id] ?? [];
        return this.call("light", ls.some((l) => l.on) ? "turn_off" : "turn_on", { entity_id: ls.map((l) => l.entity) });
      }
      case "toggle": return this.call("light", "toggle", { entity_id: id });
      case "fan": return this.call("switch", "toggle", { entity_id: id });
      case "scene": return this.call("scene", "turn_on", { entity_id: id });
      case "all_on": return this.call("light", "turn_on", { entity_id: ids });
      case "all_off": return this.call("light", "turn_off", { entity_id: ids });
    }
  }

  styles() {
    return `
    .light { border-radius: 18px; padding: 12px; border: 1px solid var(--sb-line); background: var(--sb-card); color: inherit;
      font: inherit; text-align: left; cursor: pointer; display: flex; flex-direction: column; justify-content: space-between; gap: 8px; min-height: 78px;
      position: relative; overflow: hidden; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
      -webkit-tap-highlight-color: transparent; }
    .light ha-icon { --mdc-icon-size: 20px; color: var(--sb-dim); }
    .light.on { background: radial-gradient(120% 120% at 20% 0%, #5a4520, #2a2216 60%); border-color: #7a5d2a; }
    .light.on ha-icon { color: #f2c27a; }
    .light > * { position: relative; }
    .light .top { display: flex; justify-content: space-between; align-items: center; }
    .light b { font-weight: 500; font-size: 15px; }
    .light small { color: var(--sb-muted); font-size: 14px; font-variant-numeric: tabular-nums; }
    /* Slide sideways to dim; pan-y leaves vertical scrolling to the page. */
    .light.dim { touch-action: pan-y; }
    .light.dim.on { background: #211d18; }
    .light.dim::before { content: ""; position: absolute; inset: 0 auto 0 0; width: var(--level);
      background: linear-gradient(90deg, #4a3a1e, #755a2b); }
    .light.dim::after { content: ""; position: absolute; inset: auto 0 0 0; height: 5px;
      background: linear-gradient(90deg, #f2c27a var(--level), var(--sb-line) var(--level)); }
    .light.sliding { border-color: #f2c27a; }
    .light.sliding small { font-size: 20px; font-weight: 500; line-height: 20px; }
    .section .hint { float: right; color: var(--sb-dim); font-size: 13px; font-weight: 400; line-height: 20px; }
    .light.on small { color: #f2d39a; }
    .fan { display: flex; align-items: center; gap: 8px; border: 1px solid var(--sb-line); border-radius: 999px; padding: 10px 12px;
      background: var(--sb-card); color: var(--sb-muted); font: inherit; font-size: 13px; cursor: pointer; min-width: 0;
      -webkit-tap-highlight-color: transparent; }
    .fan span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .fan ha-icon { --mdc-icon-size: 18px; flex: none; }
    .fan.on { background: var(--sb-ok-d); border-color: var(--sb-ok); color: #fff; }`;
  }
}

customElements.define("stonebridge-lights", StonebridgeLights);
