import { SbCard, esc, icon } from "../base.js";
import { parseCode, codeExpiry, timeLeft, clockLabel, randomPin } from "../headlines.js";

// type: custom:stonebridge-codes
// Guest codes for the front door. script.door_code_* does the work; each guest
// slot is one input_text helper (format in input_texts.yaml). PINs are only ever
// held in this card while adding one, never stored in an entity.
const SLOTS = [20, 21, 22, 23, 24, 25, 26, 27];
const SPANS = [["1h", "1 hour"], ["4h", "4 hours"], ["tonight", "Tonight"], ["1d", "1 day"], ["3d", "3 days"], ["1w", "1 week"], ["pick", "Pick a time"], ["never", "No end"]];

class StonebridgeCodes extends SbCard {
  static sensitive = ["remove"];

  constructor() {
    super();
    this._form = null;    // { name, pin, span, at } while adding
    this._edit = null;    // { slot, span, at } while changing an end time
    this._made = null;    // { name, pin, expires } just after adding
    this._error = null;
    this._busy = null;
    this.shadowRoot.addEventListener("input", (ev) => {
      const f = ev.target.dataset?.field, on = this._form ?? this._edit;
      if (!f || !on) return;
      if (f === "pin") ev.target.value = ev.target.value.replace(/\D/g, "").slice(0, 8);
      on[f] = ev.target.value;
    });
    // Catch up on anything skipped while typing. Delayed so a tap on a button
    // is not lost to a redraw between press and release.
    this.shadowRoot.addEventListener("focusout", () => {
      if (this._stale) setTimeout(() => this._stale && this._render(), 1000);
    });
  }

  entities() { return SLOTS.map((n) => `input_text.door_code_${n}`); }

  // A redraw replaces the inputs, which would drop focus and the keyboard.
  _render() {
    this._stale = this.shadowRoot.activeElement?.localName === "input";
    if (!this._stale) super._render();
  }
  _onClick(ev) {
    if (ev.composedPath().some((n) => n.dataset?.action)) this.shadowRoot.activeElement?.blur();
    super._onClick(ev);
  }

  render() {
    const ready = SLOTS.every((n) => this.obj(`input_text.door_code_${n}`));
    const codes = SLOTS.map((n) => ({ slot: n, ...parseCode(this.obj(`input_text.door_code_${n}`)?.state) })).filter((c) => c.state)
      .sort((a, b) => (a.expires || Infinity) - (b.expires || Infinity));
    const full = codes.length >= SLOTS.length;
    return `
    <div class="card">
      <div class="top">
        <span class="title">${icon("mdi:dialpad")}Door codes</span>
        ${ready && !this._form ? `<button class="chip" data-action="new" ${full ? "disabled" : ""}>${full ? "All 8 in use" : "Add code"}</button>` : ""}
      </div>
      ${this._made ? this.made() : ""}
      ${this._form ? this.form() : ""}
      ${this._error ? `<div class="sub tone-alert" role="alert">${esc(this._error)}</div>` : ""}
      ${!ready ? `<div class="sub">Door codes aren't set up in Home Assistant yet.</div>`
        : codes.length ? codes.map((c) => this.code(c)).join("")
        : this._form || this._made ? "" : `<div class="sub">No guest codes. Add one for a visitor and it comes off the lock when its time is up.</div>`}
      ${ready ? `<div class="sub foot">Codes set on the lock itself aren't listed here.</div>` : ""}
    </div>`;
  }

  made() {
    const m = this._made;
    return `<div class="made">
      <div class="sub">${esc(m.name)}'s code</div>
      <div class="pin">${esc(m.pin)}</div>
      <div class="sub">${m.expires ? `Works until ${esc(clockLabel(m.expires))}.` : "Works until you delete it."} This is the only time it's shown.</div>
      <div class="chips"><button class="chip" data-action="copy">${m.copied ? "Copied" : "Copy"}</button><button class="chip mute" data-action="done">Done</button></div>
    </div>`;
  }

  form() {
    const f = this._form, busy = this._busy === "add";
    return `<div class="form">
      <label>Who is it for?<input data-field="name" maxlength="40" autocomplete="off" placeholder="Dog walker" value="${esc(f.name)}"></label>
      <label>Code<span class="pinrow"><input data-field="pin" class="pinin" inputmode="numeric" autocomplete="off" value="${esc(f.pin)}">
        <button class="chip mute" data-action="reroll" aria-label="New random code">${icon("mdi:dice-5-outline")}</button></span></label>
      <div class="lbl">Works for</div>
      ${this.spans(f)}
      <div class="chips"><button class="chip go" data-action="add" ${busy ? "disabled" : ""}>${busy ? "Sending to the lock…" : "Add to lock"}</button>
        <button class="chip mute" data-action="cancel" ${busy ? "disabled" : ""}>Cancel</button></div>
    </div>`;
  }

  spans(s) {
    return `<div class="chips">${SPANS.map(([k, label]) => `<button class="chip ${s.span === k ? "sel" : "mute"}" aria-pressed="${s.span === k}" data-action="span:${k}">${label}</button>`).join("")}</div>
      ${s.span === "pick" ? `<input type="datetime-local" aria-label="End time" data-field="at" value="${esc(s.at)}">` : ""}`;
  }

  code(c) {
    const rm = `remove:${c.slot}`, busy = this._busy === rm;
    const left = c.state === "adding" ? "Adding…" : c.state === "removing" ? (c.failures > 2 ? "Lock not responding, still removing" : "Removing…")
      : !c.expires ? "No end" : timeLeft(c.expires);
    const editing = this._edit?.slot === c.slot;
    return `<div class="code">
      <div class="who"><b>${esc(c.name)}</b>
        <span class="sub ${c.state === "removing" && c.failures > 2 ? "tone-alert" : ""}">${esc(left)}${c.state === "on" && c.expires ? ` · until ${esc(clockLabel(c.expires))}` : ""}</span></div>
      ${c.state === "adding" ? "" : `<div class="chips">
        ${c.state === "on" ? `<button class="chip mute" data-action="edit:${c.slot}">${editing ? "Close" : "Change time"}</button>` : ""}
        <button class="chip ${this.isPending(rm) ? "warn pending" : "mute"}" data-action="${rm}" ${busy ? "disabled" : ""}>${busy ? "Deleting…" : this.pendingLabel(rm, "Delete", "Tap again")}</button></div>`}
      ${editing && c.state === "on" ? `<div class="form">${this.spans(this._edit)}<div class="chips"><button class="chip go" data-action="save">Save</button></div></div>` : ""}
    </div>`;
  }

  handle(action) {
    const [verb, arg] = action.split(":");
    this._error = null;
    switch (verb) {
      case "new": this._made = this._edit = null; this._form = { name: "", pin: randomPin(), span: "1d", at: "" }; return;
      case "cancel": this._form = null; return;
      case "done": this._made = null; return;
      case "reroll": this._form.pin = randomPin(); return;
      case "span": (this._form ?? this._edit).span = arg; return;
      case "edit": this._form = null; this._edit = this._edit?.slot === +arg ? null : { slot: +arg, span: "1d", at: "" }; return;
      case "copy": return this.copy();
      case "add": return this.add();
      case "save": return this.save();
      case "remove": return this.run(action, "door_code_remove", { slot: +arg });
    }
  }

  // Calls a script that answers { ok, error }; shows the error, returns ok.
  async run(busy, script, data) {
    if (this._busy) return false;
    this._busy = busy;
    try {
      const r = (await this._hass.callService("script", script, data, undefined, false, true))?.response;
      this._error = r?.ok ? null : r?.error || "Home Assistant gave no answer. Check the list below.";
      return !!r?.ok;
    } catch (e) {
      this._error = `Home Assistant refused: ${e?.message ?? e}`;
      return false;
    } finally { this._busy = null; this._render(); }
  }

  async add() {
    const f = this._form, name = f.name.trim(), expires = codeExpiry(f.span, f.at);
    if (!name) { this._error = "Say who the code is for."; return; }
    if (!/^\d{4,8}$/.test(f.pin)) { this._error = "The code must be 4 to 8 digits."; return; }
    if (expires == null) { this._error = "Pick an end time in the future."; return; }
    const pin = f.pin;
    if (await this.run("add", "door_code_add", { name, code: pin, expires })) {
      this._form = null; this._made = { name, pin, expires }; this._render();
    }
  }

  async save() {
    const expires = codeExpiry(this._edit.span, this._edit.at);
    if (expires == null) { this._error = "Pick an end time in the future."; return; }
    if (await this.run("save", "door_code_set_expiry", { slot: this._edit.slot, expires })) { this._edit = null; this._render(); }
  }

  async copy() {
    try { await navigator.clipboard.writeText(this._made.pin); this._made.copied = true; }
    catch { this._error = "Copying isn't allowed here. Press and hold the code instead."; }
    this._render();
  }

  styles() {
    return `
    button.chip { background: none; font: inherit; font-size: 14px; min-height: 40px; padding: 8px 14px; cursor: pointer; display: inline-flex; align-items: center; }
    button.chip:disabled { opacity: .5; cursor: default; }
    button.chip.go { background: var(--sb-ok-d); border-color: var(--sb-ok-d); color: #fff; }
    button.chip.sel { background: #16302d; }
    button.chip ha-icon { --mdc-icon-size: 20px; }
    .top { display: flex; justify-content: space-between; align-items: center; min-height: 40px; margin-bottom: 6px; }
    .title { display: flex; align-items: center; gap: 10px; font-size: 18px; font-weight: 500; }
    .title ha-icon { color: var(--sb-info); }
    .code { border-top: 1px solid var(--sb-line); padding: 12px 0; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
    .who { flex-basis: 100%; min-width: 0; } .who b { display: block; font-weight: 500; font-size: 16px; overflow-wrap: anywhere; }
    .code .form { flex-basis: 100%; padding: 0; }
    .form { display: flex; flex-direction: column; gap: 12px; padding: 6px 0 16px; }
    .form label, .lbl { color: var(--sb-muted); font-size: 14px; }
    input { display: block; width: 100%; margin-top: 6px; min-height: 46px; padding: 8px 14px; font: inherit; font-size: 16px; color: var(--sb-text);
      background: #10141b; border: 1px solid var(--sb-line); border-radius: 14px; color-scheme: dark; }
    input:focus-visible, button:focus-visible { outline: 2px solid var(--sb-ok); outline-offset: 2px; }
    .pinrow { display: flex; gap: 10px; align-items: center; margin-top: 6px; } .pinrow input { margin: 0; }
    .pinin { font-size: 20px; letter-spacing: 3px; font-variant-numeric: tabular-nums; }
    .made { background: #16302d; border-radius: 18px; padding: 14px 16px; margin: 6px 0 14px; }
    .made .chips { margin-top: 12px; }
    .pin { font-size: 36px; letter-spacing: 6px; font-variant-numeric: tabular-nums; user-select: all; margin: 2px 0 4px; }
    .foot { font-size: 13px; border-top: 1px solid var(--sb-line); padding-top: 12px; margin-top: 6px; }`;
  }
}
customElements.define("stonebridge-codes", StonebridgeCodes);
