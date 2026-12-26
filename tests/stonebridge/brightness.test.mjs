import { test } from "node:test";
import assert from "node:assert/strict";
import { dimmable, dragLevel } from "../../www/stonebridge/brightness.js";

const light = (state, modes) => ({ state, attributes: modes ? { supported_color_modes: modes } : {} });

test("dimmable: brightness and colour lights, on or off", () => {
  assert.equal(dimmable(light("on", ["brightness"])), true);
  assert.equal(dimmable(light("off", ["rgb"])), true);
});

test("dimmable: not for on/off lights, unavailable or missing ones", () => {
  assert.equal(dimmable(light("on", ["onoff"])), false);
  assert.equal(dimmable(light("unavailable", ["brightness"])), false);
  assert.equal(dimmable(light("off")), false);
  assert.equal(dimmable(undefined), false);
});

test("dragLevel is relative to the starting level", () => {
  assert.equal(dragLevel(40, 0, 160), 40);
  assert.equal(dragLevel(40, 80, 160), 90);
  assert.equal(dragLevel(0, 16, 160), 10);
});

test("dragLevel stays within 1..100", () => {
  assert.equal(dragLevel(40, -500, 160), 1);
  assert.equal(dragLevel(40, 500, 160), 100);
});
