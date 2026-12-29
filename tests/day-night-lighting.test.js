import { test, expect } from 'bun:test';
import { Game } from '../js/simulation/core/game.js';
import { BASE_TPS } from '../js/ui/core/loop.js';
import { WorldInstancer } from '../js/gpu2d/worldInstancer.js';
import { collectSettlementLight } from '../js/renderer/civ/settlementLights.js';
import { getActiveLightingHour, sampleTimeOfDayGrade as grade } from '../js/renderer/effects/timeOfDayGrade.js';
import { selectHudSnapshot } from '../js/ui/hud/hudViewModel.js';
import { formatClockTime, getDayHour, getDayPhase } from '../js/simulation/world/dayCycle.js';

test('a campaign day takes four minutes at normal speed, including after loading an older town', () => {
  const game = Game.create({ scenario: 'human_history_10k', seed: 1 });
  const duration = 4 * 60 * BASE_TPS;
  expect(game.state.settings.dayCycleTicks).toBe(duration);
  const old = JSON.parse(game.serialize());
  old.revision = 2;
  old.settings.dayCycleTicks = 2400;
  old.tick = 3 * 2400 + 1675; // 23:45, just before midnight
  const loaded = Game.deserialize(old);
  expect(loaded.state.tick).toBe(old.tick);
  expect(getDayHour(loaded.state)).toBeCloseTo(getDayHour(old), 8);
  expect(loaded.state.settings.dayCycleTicks).toBe(duration);
  const saved = Game.deserialize(loaded.serialize()).state;
  saved.tick += duration / 24;
  expect(selectHudSnapshot(saved).topBar.clock).toBe('00:45');
  expect(getActiveLightingHour(saved)).toBeCloseTo(0.75);
  old.settings.dayCycleTicks = 1200;
  expect(Game.deserialize(old).state.settings.dayCycleTicks).toBe(1200);
});

test('campaign local clock and lighting share the simulation day including custom speeds and wrap', () => {
  for (const dayCycleTicks of [9600, 2400, 480, 1200]) {
    for (const fraction of [0, 0.25, 0.5, 17/24, 0.95, 1, 2.75]) {
      const state = { settings: { civRtsMode: true, dayCycleTicks }, tick: Math.round(dayCycleTicks * fraction) };
      const hud = selectHudSnapshot(state).topBar;
      expect(hud.clock).toBe(formatClockTime(getDayHour(state)));
      expect(hud.phase).toBe(getDayPhase(state));
      expect(getActiveLightingHour(state)).toBeCloseTo((7 + 24 * fraction) % 24, 6);
    }
  }
  expect(selectHudSnapshot({ tick: 0 }).topBar.clock).toBe('00:00:00');
});

test('full day is continuous and periodic with no pre-dawn brightening at midnight', () => {
  expect(grade(-1)).toEqual(grade(23));
  expect(grade(0)).toEqual(grade(24));
  let prev = grade(0);
  for (let min = 1; min <= 1440; min++) {
    const g = grade(min / 60);
    expect(g.dusk + g.night).toBeLessThanOrEqual(1.000001);
    for (const field of ['dusk', 'night', 'emissiveStrength']) {
      expect(g[field]).toBeGreaterThanOrEqual(0);
      expect(Math.abs(g[field] - prev[field])).toBeLessThan(0.025);
    }
    for (const field of ['shadowRgb', 'ambientRgb', 'neutralWashRgb', 'keyLightRgb', 'contextualWhiteRgb']) {
      expect(Math.max(...g[field].map((v,i) => Math.abs(v - prev[field][i])))).toBeLessThanOrEqual(3);
    }
    if (min <= 270 || min >= 1290) expect(g.night).toBe(1);
    prev = g;
  }
});

test('day has no local glow; dusk splits warm key from violet shadows; night reserves warmth for lamps', () => {
  const day = grade(13), dusk = grade(18.75), night = grade(0);
  expect([day.dusk, day.night, day.emissiveStrength]).toEqual([0,0,0]);
  expect(dusk.dusk).toBeGreaterThan(0.8);
  expect(dusk.keyLightRgb[0]).toBeGreaterThan(dusk.keyLightRgb[1]);
  expect(dusk.shadowRgb[2]).toBeGreaterThan(dusk.shadowRgb[0]);
  expect([night.keyAlpha, night.night, night.emissiveStrength]).toEqual([0,1,1]);
  const [r,g,b] = night.neutralWashRgb;
  expect(b > r && r > g).toBe(true);
  expect(night.contextualWhiteRgb[0]).toBeGreaterThan(night.contextualWhiteRgb[2]);
});

test('dawn has cool sky fill and a softer key than the amber evening', () => {
  for (const hour of [5.5, 6, 6.6, 7, 7.5]) {
    const { ambientRgb: [r, green, b], shadowRgb, keyLightRgb } = grade(hour);
    expect(b).toBeGreaterThan(green);
    expect(green - r).toBeGreaterThan(35);
    expect(shadowRgb[1]).toBeGreaterThan(shadowRgb[0]);
    expect(keyLightRgb[2]).toBeGreaterThan(grade(17.5).keyLightRgb[2]);
  }
  for (const hour of [17.5, 18, 18.75, 19]) {
    const { shadowRgb: [r, green, b], keyLightRgb } = grade(hour);
    expect(b > r && r > green).toBe(true);
    expect(keyLightRgb[1] - keyLightRgb[2]).toBeGreaterThan(60);
  }
});

test('twilight moves through violet bounce without mixing daytime green into moonlight', () => {
  for (let min = 0; min < 1440; min++) {
    const g = grade(min / 60);
    if (g.night > 0) expect(g.dusk + g.night).toBeCloseTo(1, 8);
    if (g.dusk + g.night > 0.99) {
      const [r, green, b] = g.neutralWashRgb;
      expect(b).toBeGreaterThan(r);
      expect(r).toBeGreaterThan(green);
      expect(g.shadowRgb[2]).toBeGreaterThan(g.shadowRgb[0]);
    }
  }
  expect(grade(6.6).dusk).toBeCloseTo(1);
  expect(grade(17.5).dusk).toBe(1);
});

function lamp(typeId, props = {}, zoom = 1, tick = null, eraIndex = 0) {
  const out = [];
  collectSettlementLight(out, { sx: 300, sy: 210, eraIndex,
    entity: { typeId, x: 3, y: 5, hp: 100, completed: true, ...props } }, zoom, tick);
  return out;
}

test('hearth stays on the sprite across zoom, crafting brightens the workshop, empty sites never glow', () => {
  expect(lamp('civic_center', {}, 2)).toEqual([302,250,206,1]);
  expect(lamp('mud_hut', { hp: 0 })).toEqual([]);
  expect(lamp('armory_workshop', { completed: false })).toEqual([]);
  expect(lamp('palisade_wall')).toEqual([]);
  expect(lamp('armory_workshop', { craftJob: {} })[2]).toBeGreaterThan(lamp('armory_workshop')[2]);
  expect(lamp('mud_hut', {}, 1, 7)).toEqual(lamp('mud_hut', {}, 1, 7));
  expect(lamp('mud_hut', {}, 1, 7)).not.toEqual(lamp('mud_hut', {}, 1, 8));
  expect(lamp('arcology', {}, 1, 7, 7)).toEqual(lamp('arcology', {}, 1, 8, 7));
});

test('sprite batch clears old emitters, reverses shadow direction and restores ungraded geometry', () => {
  const batch = new WorldInstancer(null, 'bgra8unorm', { capacity: 2 });
  batch.lights.push(...lamp('mud_hut'));
  batch.beginFrame();
  expect(batch.lights).toEqual([]);
  batch.device = { queue: { writeBuffer() {} } };
  batch.uniformBuffer = {};
  function sun(g) { batch.setView(800,600,g); return [...batch.uniforms.slice(4,8)]; }
  expect(sun(grade(7))[0]).toBeGreaterThan(0);
  expect(sun(grade(18))[0]).toBeLessThan(0);
  expect(sun(grade(18))[1]).toBeGreaterThan(sun(grade(13))[1]);
  expect(sun(grade(23))).toEqual(sun(grade(4)));
  expect(sun(null)).toEqual([1,1,1,0]);
});
