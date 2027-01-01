/**
 * 0 A.D.-style declarative SoundGroup catalog for real field & foley recordings.
 *
 * Each group defines:
 *  - files: relative URLs under `./assets/audio/sfx/` (safe for subpath deploys)
 *  - bus: 'ui' | 'action' | 'ambient' (0 A.D. separated gain buses)
 *  - gain: [min, max] calibrated loudness range (RandGain)
 *  - pitch: [min, max] subtle playbackRate range (RandPitch)
 *  - priority: 0..100 (higher survives / steals voices under dense battles)
 *  - thresholdMs: minimum gap between triggers (0 A.D. Threshold density culling)
 *  - maxConcurrent: per-group simultaneous voice cap
 *  - maxDurSec: optional trim + smooth tail fade so long clips fit brisk RTS pacing
 *  - fadeInSec / fadeOutSec: anti-click envelope times
 *  - airFilter: if true, applies distance/zoom low-pass air absorption
 *  - duck: optional ambient duck depth (0..0.6) for dramatic cues
 *  - loop: true for continuous ambient beds
 */

/** 0 A.D. inspired default bus balance (mirrors default.cfg [sound]). */
export const BUS_GAINS = Object.freeze({
  ui: 0.68,
  action: 0.72,
  ambient: 0.46,
});

/** @type {Readonly<Record<string, any>>} */
export const SOUND_GROUPS = Object.freeze({
  // --- Resource gathering (0 A.D. CC-BY-SA 3.0 multi-variant foley) ---
  chop: {
    files: ['./assets/audio/sfx/0ad/chop/chop_01.ogg', './assets/audio/sfx/0ad/chop/chop_02.ogg', './assets/audio/sfx/0ad/chop/chop_03.ogg', './assets/audio/sfx/0ad/chop/chop_04.ogg'],
    bus: 'action', gain: [0.34, 0.46], pitch: [0.9, 1.12], priority: 50,
    thresholdMs: 130, maxConcurrent: 2, maxDurSec: 0.9, fadeInSec: 0.008, fadeOutSec: 0.14, airFilter: true,
  },
  mine: {
    files: ['./assets/audio/sfx/0ad/mine_stone/stone_01.ogg', './assets/audio/sfx/0ad/mine_stone/stone_02.ogg', './assets/audio/sfx/0ad/mine_stone/stone_03.ogg', './assets/audio/sfx/0ad/mine_stone/stone_04.ogg'],
    bus: 'action', gain: [0.32, 0.44], pitch: [0.9, 1.14], priority: 50,
    thresholdMs: 140, maxConcurrent: 2, maxDurSec: 0.9, fadeInSec: 0.006, fadeOutSec: 0.14, airFilter: true,
  },
  mine_metal: {
    files: ['./assets/audio/sfx/0ad/mine_metal/metal_01.ogg', './assets/audio/sfx/0ad/mine_metal/metal_02.ogg', './assets/audio/sfx/0ad/mine_metal/metal_03.ogg'],
    bus: 'action', gain: [0.3, 0.42], pitch: [0.92, 1.12], priority: 52,
    thresholdMs: 140, maxConcurrent: 2, maxDurSec: 0.85, fadeInSec: 0.005, fadeOutSec: 0.14, airFilter: true,
  },
  forage: {
    files: ['./assets/audio/sfx/0ad/forage/forage_01.ogg', './assets/audio/sfx/0ad/forage/forage_02.ogg', './assets/audio/sfx/0ad/forage/forage_03.ogg'],
    bus: 'action', gain: [0.28, 0.38], pitch: [0.92, 1.1], priority: 44,
    thresholdMs: 180, maxConcurrent: 2, maxDurSec: 1.0, fadeInSec: 0.015, fadeOutSec: 0.2, airFilter: true,
  },
  farm: {
    files: ['./assets/audio/sfx/0ad/farm/farm_01.ogg', './assets/audio/sfx/0ad/farm/farm_02.ogg', './assets/audio/sfx/0ad/farm/farm_03.ogg'],
    bus: 'action', gain: [0.28, 0.38], pitch: [0.9, 1.1], priority: 44,
    thresholdMs: 190, maxConcurrent: 2, maxDurSec: 1.0, fadeInSec: 0.01, fadeOutSec: 0.18, airFilter: true,
  },
  build: {
    files: [
      './assets/audio/sfx/0ad/build_wood/build_wood_01.ogg', './assets/audio/sfx/0ad/build_wood/build_wood_02.ogg',
      './assets/audio/sfx/0ad/build_wood/build_wood_03.ogg', './assets/audio/sfx/0ad/build_wood/build_wood_04.ogg',
    ],
    bus: 'action', gain: [0.34, 0.46], pitch: [0.9, 1.12], priority: 58,
    thresholdMs: 140, maxConcurrent: 2, maxDurSec: 1.1, fadeInSec: 0.008, fadeOutSec: 0.16, airFilter: true,
  },
  build_stone: {
    files: [
      './assets/audio/sfx/0ad/build_stone/build_stone_01.ogg', './assets/audio/sfx/0ad/build_stone/build_stone_02.ogg', './assets/audio/sfx/0ad/build_stone/build_stone_03.ogg',
    ],
    bus: 'action', gain: [0.32, 0.44], pitch: [0.9, 1.1], priority: 58,
    thresholdMs: 150, maxConcurrent: 2, maxDurSec: 1.1, fadeInSec: 0.008, fadeOutSec: 0.16, airFilter: true,
  },
  construct_hammer: {
    files: ['./assets/audio/sfx/construction/construct_hammering_wood.ogg'],
    bus: 'action', gain: [0.32, 0.4], pitch: [0.95, 1.06], priority: 55,
    thresholdMs: 600, maxConcurrent: 1, maxDurSec: 1.8, fadeInSec: 0.015, fadeOutSec: 0.35, airFilter: true,
  },
  construct_chisel: {
    files: ['./assets/audio/sfx/construction/construct_stone_chisel.ogg'],
    bus: 'action', gain: [0.28, 0.36], pitch: [0.95, 1.06], priority: 52,
    thresholdMs: 600, maxConcurrent: 1, maxDurSec: 1.7, fadeInSec: 0.015, fadeOutSec: 0.35, airFilter: true,
  },
  construct_drill: {
    files: ['./assets/audio/sfx/construction/construct_heavy_quarry_drill.ogg'],
    bus: 'action', gain: [0.2, 0.28], pitch: [0.96, 1.05], priority: 42,
    thresholdMs: 1200, maxConcurrent: 1, maxDurSec: 2.0, fadeInSec: 0.04, fadeOutSec: 0.45, airFilter: true,
  },
  building_complete: {
    files: ['./assets/audio/sfx/construction/construct_complete_chime.ogg'],
    bus: 'ui', gain: [0.42, 0.48], pitch: [0.98, 1.02], priority: 92,
    thresholdMs: 600, maxConcurrent: 1, maxDurSec: 3.0, fadeInSec: 0.01, fadeOutSec: 0.55, duck: 0.28,
  },

  // --- Combat (0 A.D. CC-BY-SA 3.0 + real recordings) ---
  melee: {
    files: [
      './assets/audio/sfx/0ad/sword/sword_01.ogg', './assets/audio/sfx/0ad/sword/sword_02.ogg', './assets/audio/sfx/0ad/sword/sword_03.ogg', './assets/audio/sfx/0ad/sword/sword_04.ogg',
      './assets/audio/sfx/units/bronze_sword_clash.ogg',
    ],
    bus: 'action', gain: [0.3, 0.42], pitch: [0.88, 1.14], priority: 64,
    thresholdMs: 110, maxConcurrent: 3, maxDurSec: 0.9, fadeInSec: 0.005, fadeOutSec: 0.14, airFilter: true,
  },
  spear: {
    files: ['./assets/audio/sfx/0ad/spear/spear_01.ogg', './assets/audio/sfx/0ad/spear/spear_02.ogg', './assets/audio/sfx/0ad/spear/spear_03.ogg'],
    bus: 'action', gain: [0.3, 0.42], pitch: [0.89, 1.13], priority: 64,
    thresholdMs: 110, maxConcurrent: 3, maxDurSec: 0.85, fadeInSec: 0.005, fadeOutSec: 0.14, airFilter: true,
  },
  club: {
    files: ['./assets/audio/sfx/units/wood_club_break_impact.ogg'],
    bus: 'action', gain: [0.3, 0.4], pitch: [0.9, 1.12], priority: 60,
    thresholdMs: 160, maxConcurrent: 2, maxDurSec: 0.8, fadeInSec: 0.008, fadeOutSec: 0.18, airFilter: true,
  },
  arrow: {
    files: ['./assets/audio/sfx/0ad/bow/bow_01.ogg', './assets/audio/sfx/0ad/bow/bow_02.ogg', './assets/audio/sfx/0ad/bow/bow_03.ogg', './assets/audio/sfx/0ad/bow/bow_04.ogg'],
    bus: 'action', gain: [0.28, 0.38], pitch: [0.92, 1.12], priority: 60,
    thresholdMs: 105, maxConcurrent: 3, maxDurSec: 0.9, fadeInSec: 0.005, fadeOutSec: 0.15, airFilter: true,
  },
  chariot: {
    files: ['./assets/audio/sfx/animals/horse_gallop.ogg'],
    bus: 'action', gain: [0.28, 0.38], pitch: [0.92, 1.08], priority: 54,
    thresholdMs: 450, maxConcurrent: 2, maxDurSec: 1.8, fadeInSec: 0.04, fadeOutSec: 0.35, airFilter: true,
  },
  cannon: {
    files: ['./assets/audio/sfx/units/cannon_salute_fire.ogg'],
    bus: 'action', gain: [0.46, 0.56], pitch: [0.9, 1.08], priority: 78,
    thresholdMs: 180, maxConcurrent: 2, maxDurSec: 2.6, fadeInSec: 0.008, fadeOutSec: 0.55, airFilter: true, duck: 0.22,
  },
  elephant_trumpet: {
    files: ['./assets/audio/sfx/animals/mammoth_elephant_trumpet.ogg'],
    bus: 'action', gain: [0.34, 0.44], pitch: [0.92, 1.06], priority: 78,
    thresholdMs: 1600, maxConcurrent: 1, maxDurSec: 1.8, fadeInSec: 0.02, fadeOutSec: 0.35, airFilter: true, duck: 0.22,
  },

  // --- Economy / Milestones / Unit Cues ---
  dropoff: {
    files: ['./assets/audio/sfx/units/trade_coins_dropoff.ogg'],
    bus: 'ui', gain: [0.26, 0.32], pitch: [0.95, 1.06], priority: 56,
    thresholdMs: 280, maxConcurrent: 1, maxDurSec: 1.1, fadeInSec: 0.01, fadeOutSec: 0.25,
  },
  era_up: {
    files: ['./assets/audio/sfx/units/shaman_spirit_gong.ogg'],
    bus: 'ui', gain: [0.54, 0.58], pitch: [0.98, 1.02], priority: 100,
    thresholdMs: 800, maxConcurrent: 1, maxDurSec: 4.2, fadeInSec: 0.01, fadeOutSec: 0.9, duck: 0.45,
  },
  wonder_complete: {
    files: ['./assets/audio/sfx/units/shaman_spirit_gong.ogg'],
    bus: 'ui', gain: [0.56, 0.6], pitch: [0.95, 0.98], priority: 100,
    thresholdMs: 1000, maxConcurrent: 1, maxDurSec: 4.4, fadeInSec: 0.01, fadeOutSec: 1.0, duck: 0.48,
  },
  city_capture: {
    files: ['./assets/audio/sfx/units/chief_watch_horn.ogg'],
    bus: 'ui', gain: [0.5, 0.55], pitch: [0.96, 1.02], priority: 95,
    thresholdMs: 1000, maxConcurrent: 1, maxDurSec: 3.4, fadeInSec: 0.02, fadeOutSec: 0.7, duck: 0.42,
  },
  victory_fanfare: {
    files: ['./assets/audio/sfx/units/human_war_cry_rally.ogg'],
    bus: 'ui', gain: [0.46, 0.52], pitch: [0.98, 1.02], priority: 100,
    thresholdMs: 1500, maxConcurrent: 1, maxDurSec: 3.2, fadeInSec: 0.04, fadeOutSec: 0.65, duck: 0.4,
  },
  diplomacy_chime: {
    files: ['./assets/audio/sfx/construction/construct_complete_chime.ogg'],
    bus: 'ui', gain: [0.32, 0.36], pitch: [1.04, 1.08], priority: 84,
    thresholdMs: 400, maxConcurrent: 1, maxDurSec: 2.2, fadeInSec: 0.01, fadeOutSec: 0.5,
  },
  horn: {
    files: ['./assets/audio/sfx/units/chief_watch_horn.ogg'],
    bus: 'action', gain: [0.4, 0.46], pitch: [0.95, 1.05], priority: 88,
    thresholdMs: 1800, maxConcurrent: 1, maxDurSec: 3.2, fadeInSec: 0.02, fadeOutSec: 0.6, airFilter: true, duck: 0.32,
  },
  war_cry: {
    files: ['./assets/audio/sfx/units/human_war_cry_rally.ogg'],
    bus: 'action', gain: [0.32, 0.4], pitch: [0.94, 1.06], priority: 74,
    thresholdMs: 2500, maxConcurrent: 1, maxDurSec: 2.6, fadeInSec: 0.04, fadeOutSec: 0.5, airFilter: true,
  },
  crowd_awe: {
    files: ['./assets/audio/sfx/units/human_crowd_reaction.ogg'],
    bus: 'ui', gain: [0.32, 0.38], pitch: [0.97, 1.04], priority: 76,
    thresholdMs: 2000, maxConcurrent: 1, maxDurSec: 2.8, fadeInSec: 0.06, fadeOutSec: 0.6,
  },
  quench: {
    files: ['./assets/audio/sfx/buildings/bronze_smithy_quench_hiss.ogg'],
    bus: 'action', gain: [0.22, 0.3], pitch: [0.93, 1.08], priority: 34,
    thresholdMs: 4000, maxConcurrent: 1, maxDurSec: 2.4, fadeInSec: 0.03, fadeOutSec: 0.6, airFilter: true,
  },
  water_splash: {
    files: ['./assets/audio/sfx/water/water_wade_fishing_splash.ogg'],
    bus: 'action', gain: [0.2, 0.28], pitch: [0.9, 1.12], priority: 30,
    thresholdMs: 2200, maxConcurrent: 1, maxDurSec: 1.8, fadeInSec: 0.03, fadeOutSec: 0.45, airFilter: true,
  },

  // --- 0 A.D. subtle selection cues (UI bus, crisp & quiet) ---
  sel_tree: {
    files: ['./assets/audio/sfx/0ad/select/sel_tree.ogg'],
    bus: 'ui', gain: [0.32, 0.36], pitch: [0.96, 1.04], priority: 66,
    thresholdMs: 90, maxConcurrent: 1, maxDurSec: 1.2, fadeInSec: 0.006, fadeOutSec: 0.16,
  },
  sel_stone: {
    files: ['./assets/audio/sfx/0ad/select/sel_stone.ogg'],
    bus: 'ui', gain: [0.32, 0.36], pitch: [0.96, 1.04], priority: 66,
    thresholdMs: 90, maxConcurrent: 1, maxDurSec: 1.2, fadeInSec: 0.006, fadeOutSec: 0.16,
  },
  sel_metal: {
    files: ['./assets/audio/sfx/0ad/select/sel_metal.ogg'],
    bus: 'ui', gain: [0.32, 0.36], pitch: [0.96, 1.04], priority: 66,
    thresholdMs: 90, maxConcurrent: 1, maxDurSec: 1.2, fadeInSec: 0.006, fadeOutSec: 0.16,
  },
  sel_fruit: {
    files: ['./assets/audio/sfx/0ad/select/sel_fruit.ogg'],
    bus: 'ui', gain: [0.32, 0.36], pitch: [0.96, 1.04], priority: 66,
    thresholdMs: 90, maxConcurrent: 1, maxDurSec: 1.2, fadeInSec: 0.006, fadeOutSec: 0.16,
  },
  sel_civ_center: {
    files: ['./assets/audio/sfx/0ad/select/sel_civ_center.ogg'],
    bus: 'ui', gain: [0.36, 0.4], pitch: [0.98, 1.02], priority: 70,
    thresholdMs: 110, maxConcurrent: 1, maxDurSec: 1.6, fadeInSec: 0.008, fadeOutSec: 0.22,
  },
  sel_barracks: {
    files: ['./assets/audio/sfx/0ad/select/sel_barracks.ogg'],
    bus: 'ui', gain: [0.34, 0.38], pitch: [0.98, 1.02], priority: 68,
    thresholdMs: 110, maxConcurrent: 1, maxDurSec: 1.5, fadeInSec: 0.008, fadeOutSec: 0.2,
  },
  sel_corral: {
    files: ['./assets/audio/sfx/0ad/select/sel_corral.ogg'],
    bus: 'ui', gain: [0.34, 0.38], pitch: [0.98, 1.02], priority: 68,
    thresholdMs: 110, maxConcurrent: 1, maxDurSec: 1.5, fadeInSec: 0.008, fadeOutSec: 0.2,
  },
  sel_dock: {
    files: ['./assets/audio/sfx/0ad/select/sel_dock.ogg'],
    bus: 'ui', gain: [0.34, 0.38], pitch: [0.98, 1.02], priority: 68,
    thresholdMs: 110, maxConcurrent: 1, maxDurSec: 1.6, fadeInSec: 0.008, fadeOutSec: 0.2,
  },
  sel_house: {
    files: ['./assets/audio/sfx/0ad/select/sel_house.ogg'],
    bus: 'ui', gain: [0.3, 0.34], pitch: [0.98, 1.02], priority: 66,
    thresholdMs: 100, maxConcurrent: 1, maxDurSec: 1.3, fadeInSec: 0.008, fadeOutSec: 0.18,
  },
  sel_farmstead: {
    files: ['./assets/audio/sfx/0ad/select/sel_farmstead.ogg'],
    bus: 'ui', gain: [0.32, 0.36], pitch: [0.98, 1.02], priority: 66,
    thresholdMs: 100, maxConcurrent: 1, maxDurSec: 1.4, fadeInSec: 0.008, fadeOutSec: 0.18,
  },
  sel_field: {
    files: ['./assets/audio/sfx/0ad/select/sel_field.ogg'],
    bus: 'ui', gain: [0.3, 0.34], pitch: [0.98, 1.02], priority: 66,
    thresholdMs: 100, maxConcurrent: 1, maxDurSec: 1.3, fadeInSec: 0.008, fadeOutSec: 0.18,
  },
  sel_market: {
    files: ['./assets/audio/sfx/0ad/select/sel_market.ogg'],
    bus: 'ui', gain: [0.34, 0.38], pitch: [0.98, 1.02], priority: 68,
    thresholdMs: 110, maxConcurrent: 1, maxDurSec: 1.5, fadeInSec: 0.008, fadeOutSec: 0.2,
  },
  sel_stable: {
    files: ['./assets/audio/sfx/0ad/select/sel_stable.ogg'],
    bus: 'ui', gain: [0.34, 0.38], pitch: [0.98, 1.02], priority: 68,
    thresholdMs: 110, maxConcurrent: 1, maxDurSec: 1.5, fadeInSec: 0.008, fadeOutSec: 0.2,
  },
  sel_storehouse: {
    files: ['./assets/audio/sfx/0ad/select/sel_storehouse.ogg'],
    bus: 'ui', gain: [0.32, 0.36], pitch: [0.98, 1.02], priority: 66,
    thresholdMs: 100, maxConcurrent: 1, maxDurSec: 1.4, fadeInSec: 0.008, fadeOutSec: 0.18,
  },
  sel_temple: {
    files: ['./assets/audio/sfx/0ad/select/sel_temple.ogg'],
    bus: 'ui', gain: [0.34, 0.38], pitch: [0.98, 1.02], priority: 70,
    thresholdMs: 110, maxConcurrent: 1, maxDurSec: 1.7, fadeInSec: 0.01, fadeOutSec: 0.25,
  },
  sel_tower: {
    files: ['./assets/audio/sfx/0ad/select/sel_tower.ogg'],
    bus: 'ui', gain: [0.34, 0.38], pitch: [0.98, 1.02], priority: 68,
    thresholdMs: 110, maxConcurrent: 1, maxDurSec: 1.5, fadeInSec: 0.008, fadeOutSec: 0.2,
  },
  sel_wonder: {
    files: ['./assets/audio/sfx/0ad/select/sel_wonder.ogg'],
    bus: 'ui', gain: [0.4, 0.44], pitch: [0.98, 1.02], priority: 74,
    thresholdMs: 150, maxConcurrent: 1, maxDurSec: 2.2, fadeInSec: 0.01, fadeOutSec: 0.35,
  },

  // --- Animals (real field recordings from user's SFX pack, tastefully trimmed & balanced) ---
  animal_lion_attack: {
    files: ['./assets/audio/sfx/animals/lion_roar_attack.ogg'],
    bus: 'action', gain: [0.32, 0.4], pitch: [0.93, 1.06], priority: 76,
    thresholdMs: 3500, maxConcurrent: 1, maxDurSec: 3.0, fadeInSec: 0.04, fadeOutSec: 0.65, airFilter: true, duck: 0.18,
  },
  animal_tiger_attack: {
    files: ['./assets/audio/sfx/animals/tiger_roar_attack.ogg'],
    bus: 'action', gain: [0.32, 0.4], pitch: [0.93, 1.06], priority: 76,
    thresholdMs: 3500, maxConcurrent: 1, maxDurSec: 2.8, fadeInSec: 0.04, fadeOutSec: 0.6, airFilter: true, duck: 0.18,
  },
  animal_bigcat_stalk: {
    files: ['./assets/audio/sfx/animals/bigcat_stalk_growl.ogg'],
    bus: 'action', gain: [0.22, 0.28], pitch: [0.92, 1.06], priority: 48,
    thresholdMs: 4000, maxConcurrent: 1, maxDurSec: 1.4, fadeInSec: 0.05, fadeOutSec: 0.3, airFilter: true,
  },
  animal_bigcat_purr: {
    files: ['./assets/audio/sfx/animals/bigcat_rest_purr_loop.ogg'],
    bus: 'action', gain: [0.12, 0.16], pitch: [0.95, 1.04], priority: 20,
    thresholdMs: 7000, maxConcurrent: 1, maxDurSec: 2.4, fadeInSec: 0.2, fadeOutSec: 0.6, airFilter: true,
  },
  animal_deer_call: {
    files: ['./assets/audio/sfx/animals/deer_elk_bugle.ogg', './assets/audio/sfx/animals/moose_stag_call.ogg'],
    bus: 'action', gain: [0.16, 0.22], pitch: [0.94, 1.08], priority: 30,
    thresholdMs: 5000, maxConcurrent: 1, maxDurSec: 2.4, fadeInSec: 0.08, fadeOutSec: 0.55, airFilter: true,
  },
  animal_deer_alert: {
    files: ['./assets/audio/sfx/animals/deer_roe_alert.ogg', './assets/audio/sfx/animals/antelope_impala_grunt.ogg'],
    bus: 'action', gain: [0.18, 0.25], pitch: [0.93, 1.09], priority: 36,
    thresholdMs: 3000, maxConcurrent: 1, maxDurSec: 1.6, fadeInSec: 0.04, fadeOutSec: 0.4, airFilter: true,
  },
  animal_boar: {
    files: ['./assets/audio/sfx/animals/wild_boar_growl.ogg'],
    bus: 'action', gain: [0.22, 0.3], pitch: [0.92, 1.08], priority: 44,
    thresholdMs: 3000, maxConcurrent: 1, maxDurSec: 1.8, fadeInSec: 0.04, fadeOutSec: 0.4, airFilter: true,
  },
  animal_wolf: {
    files: ['./assets/audio/sfx/animals/wolf_howl_call.ogg'],
    bus: 'action', gain: [0.24, 0.32], pitch: [0.92, 1.06], priority: 58,
    thresholdMs: 5000, maxConcurrent: 1, maxDurSec: 3.0, fadeInSec: 0.1, fadeOutSec: 0.7, airFilter: true,
  },
  animal_dog: {
    files: ['./assets/audio/sfx/animals/dog_bark_friendly.ogg'],
    bus: 'action', gain: [0.2, 0.28], pitch: [0.93, 1.1], priority: 46,
    thresholdMs: 3000, maxConcurrent: 1, maxDurSec: 1.5, fadeInSec: 0.02, fadeOutSec: 0.3, airFilter: true,
  },
  animal_mammoth: {
    files: ['./assets/audio/sfx/animals/mammoth_elephant_trumpet.ogg'],
    bus: 'action', gain: [0.3, 0.38], pitch: [0.86, 0.96], priority: 70,
    thresholdMs: 4000, maxConcurrent: 1, maxDurSec: 1.6, fadeInSec: 0.02, fadeOutSec: 0.35, airFilter: true,
  },
  animal_ox: {
    files: ['./assets/audio/sfx/animals/ox_cow_moo.ogg'],
    bus: 'action', gain: [0.18, 0.25], pitch: [0.92, 1.06], priority: 34,
    thresholdMs: 4500, maxConcurrent: 1, maxDurSec: 2.0, fadeInSec: 0.05, fadeOutSec: 0.4, airFilter: true,
  },
  animal_horse_neigh: {
    files: ['./assets/audio/sfx/animals/horse_neigh.ogg'],
    bus: 'action', gain: [0.22, 0.3], pitch: [0.93, 1.08], priority: 48,
    thresholdMs: 3500, maxConcurrent: 1, maxDurSec: 2.0, fadeInSec: 0.03, fadeOutSec: 0.45, airFilter: true,
  },
  animal_horse_gallop: {
    files: ['./assets/audio/sfx/animals/horse_gallop.ogg'],
    bus: 'action', gain: [0.2, 0.28], pitch: [0.92, 1.08], priority: 40,
    thresholdMs: 3000, maxConcurrent: 1, maxDurSec: 2.2, fadeInSec: 0.08, fadeOutSec: 0.45, airFilter: true,
  },
  animal_sheep: {
    files: ['./assets/audio/sfx/animals/sheep_bleat.ogg', './assets/audio/sfx/animals/goat_herd_bleat.ogg'],
    bus: 'action', gain: [0.16, 0.23], pitch: [0.93, 1.09], priority: 30,
    thresholdMs: 4500, maxConcurrent: 1, maxDurSec: 1.8, fadeInSec: 0.04, fadeOutSec: 0.4, airFilter: true,
  },
  animal_snake: {
    files: ['./assets/audio/sfx/animals/snake_rattlesnake_hiss.ogg'],
    bus: 'action', gain: [0.2, 0.27], pitch: [0.94, 1.06], priority: 46,
    thresholdMs: 3500, maxConcurrent: 1, maxDurSec: 1.7, fadeInSec: 0.04, fadeOutSec: 0.35, airFilter: true,
  },
  animal_crocodile: {
    files: ['./assets/audio/sfx/animals/crocodile_bellow.ogg'],
    bus: 'action', gain: [0.24, 0.32], pitch: [0.9, 1.04], priority: 52,
    thresholdMs: 4500, maxConcurrent: 1, maxDurSec: 2.4, fadeInSec: 0.06, fadeOutSec: 0.55, airFilter: true,
  },
  animal_peacock: {
    files: ['./assets/audio/sfx/animals/peacock_call.ogg'],
    bus: 'action', gain: [0.18, 0.24], pitch: [0.95, 1.06], priority: 34,
    thresholdMs: 5500, maxConcurrent: 1, maxDurSec: 2.2, fadeInSec: 0.05, fadeOutSec: 0.5, airFilter: true,
  },
  animal_hyena: {
    files: ['./assets/audio/sfx/animals/hyena_call.ogg'],
    bus: 'action', gain: [0.22, 0.3], pitch: [0.92, 1.08], priority: 48,
    thresholdMs: 3500, maxConcurrent: 1, maxDurSec: 1.2, fadeInSec: 0.02, fadeOutSec: 0.25, airFilter: true,
  },
  animal_monkey: {
    files: ['./assets/audio/sfx/animals/monkey_gibbon_call.ogg'],
    bus: 'action', gain: [0.16, 0.22], pitch: [0.94, 1.08], priority: 30,
    thresholdMs: 5000, maxConcurrent: 1, maxDurSec: 2.2, fadeInSec: 0.06, fadeOutSec: 0.5, airFilter: true,
  },
  animal_raptor: {
    files: ['./assets/audio/sfx/animals/eagle_bird_of_prey.ogg'],
    bus: 'action', gain: [0.16, 0.22], pitch: [0.94, 1.06], priority: 28,
    thresholdMs: 6000, maxConcurrent: 1, maxDurSec: 2.0, fadeInSec: 0.06, fadeOutSec: 0.5, airFilter: true,
  },

  // --- Ambient looping beds (ambient bus, smooth crossfades, never overpowering) ---
  amb_wind_woods: {
    files: ['./assets/audio/sfx/trees/tree_wind_woods_loop.ogg'], bus: 'ambient', gain: [0.28, 0.28], loop: true,
  },
  amb_wind_pine: {
    files: ['./assets/audio/sfx/trees/tree_wind_pine_gust_loop.ogg'], bus: 'ambient', gain: [0.3, 0.3], loop: true,
  },
  amb_storm_wind: {
    files: ['./assets/audio/sfx/trees/tree_howling_wind_loop.ogg'], bus: 'ambient', gain: [0.34, 0.34], loop: true,
  },
  amb_woodland_birds: {
    files: ['./assets/audio/sfx/trees/tree_woodland_birds_loop.ogg'], bus: 'ambient', gain: [0.26, 0.26], loop: true,
  },
  amb_dawn_chorus: {
    files: ['./assets/audio/sfx/trees/tree_dawn_chorus_loop.ogg'], bus: 'ambient', gain: [0.28, 0.28], loop: true,
  },
  amb_night_frogs: {
    files: ['./assets/audio/sfx/trees/forest_night_frogs_loop.ogg'], bus: 'ambient', gain: [0.22, 0.22], loop: true,
  },
  amb_cicadas: {
    files: ['./assets/audio/sfx/trees/forest_summer_cicadas_loop.ogg'], bus: 'ambient', gain: [0.16, 0.16], loop: true,
  },
  amb_campfire: {
    files: ['./assets/audio/sfx/buildings/civic_campfire_crackle_loop.ogg'], bus: 'ambient', gain: [0.32, 0.32], loop: true,
  },
  amb_village_hearth: {
    files: ['./assets/audio/sfx/buildings/village_campfire_ambience_loop.ogg'], bus: 'ambient', gain: [0.26, 0.26], loop: true,
  },
  amb_night_crickets: {
    files: ['./assets/audio/sfx/buildings/night_village_crickets_loop.ogg'], bus: 'ambient', gain: [0.24, 0.24], loop: true,
  },
  amb_shaman_drum: {
    files: ['./assets/audio/sfx/buildings/shaman_tribal_drum_loop.ogg'], bus: 'ambient', gain: [0.16, 0.16], loop: true,
  },
  amb_sawmill: {
    files: ['./assets/audio/sfx/buildings/lumber_sawmill_loop.ogg'], bus: 'ambient', gain: [0.22, 0.22], loop: true,
  },
  amb_smithy: {
    files: ['./assets/audio/sfx/buildings/bronze_smithy_anvil_loop.ogg'], bus: 'ambient', gain: [0.24, 0.24], loop: true,
  },
  amb_watermill: {
    files: ['./assets/audio/sfx/buildings/watermill_wooden_gears_loop.ogg'], bus: 'ambient', gain: [0.24, 0.24], loop: true,
  },
  amb_crowd: {
    files: ['./assets/audio/sfx/units/human_crowd_murmur_loop.ogg'], bus: 'ambient', gain: [0.18, 0.18], loop: true,
  },
  amb_crowd_whisper: {
    files: ['./assets/audio/sfx/units/human_crowd_whisper_loop.ogg'], bus: 'ambient', gain: [0.14, 0.14], loop: true,
  },
  amb_walk_woods: {
    files: ['./assets/audio/sfx/units/unit_walk_woods_loop.ogg'], bus: 'ambient', gain: [0.16, 0.16], loop: true,
  },
  amb_walk_snow: {
    files: ['./assets/audio/sfx/units/unit_walk_snow_loop.ogg'], bus: 'ambient', gain: [0.16, 0.16], loop: true,
  },
  amb_cart: {
    files: ['./assets/audio/sfx/units/bullock_cart_wheels_loop.ogg'], bus: 'ambient', gain: [0.18, 0.18], loop: true,
  },
  amb_stream: {
    files: ['./assets/audio/sfx/water/water_hemlock_stream_loop.ogg'], bus: 'ambient', gain: [0.24, 0.24], loop: true,
  },
  amb_river: {
    files: ['./assets/audio/sfx/water/water_river_flowing_loop.ogg'], bus: 'ambient', gain: [0.26, 0.26], loop: true,
  },
  amb_sluice: {
    files: ['./assets/audio/sfx/water/water_sluice_trickle_loop.ogg'], bus: 'ambient', gain: [0.2, 0.2], loop: true,
  },
  amb_waterfall: {
    files: ['./assets/audio/sfx/water/water_waterfall_loop.ogg'], bus: 'ambient', gain: [0.28, 0.28], loop: true,
  },
  amb_waterfall_birds: {
    files: ['./assets/audio/sfx/water/water_waterfall_birds_loop.ogg'], bus: 'ambient', gain: [0.24, 0.24], loop: true,
  },
  amb_shore: {
    files: ['./assets/audio/sfx/water/water_shore_waves_loop.ogg'], bus: 'ambient', gain: [0.28, 0.28], loop: true,
  },
  amb_pebble_beach: {
    files: ['./assets/audio/sfx/water/water_pebble_beach_loop.ogg'], bus: 'ambient', gain: [0.24, 0.24], loop: true,
  },
  amb_rain_thunder: {
    files: ['./assets/audio/sfx/water/water_rain_thunder_loop.ogg'], bus: 'ambient', gain: [0.36, 0.36], loop: true,
  },
});

/** Map every CIV_BUILDINGS id to its tailored 0 A.D. selection SoundGroup. */
export const BUILDING_SELECT_GROUP = Object.freeze({
  civic_center: 'sel_civ_center',
  mud_hut: 'sel_house',
  timber_house: 'sel_house',
  adobe_house: 'sel_house',
  manor_house: 'sel_house',
  brick_apartment: 'sel_house',
  arcology: 'sel_civ_center',
  lumber_camp: 'sel_storehouse',
  granary: 'sel_farmstead',
  granary_silo: 'sel_farmstead',
  storage_pit: 'sel_storehouse',
  storage_depot: 'sel_storehouse',
  quarry_camp: 'sel_stone',
  animal_pen: 'sel_corral',
  barracks: 'sel_barracks',
  archery_range: 'sel_barracks',
  armory_workshop: 'sel_barracks',
  bronze_smithy: 'sel_metal',
  blacksmith: 'sel_metal',
  pottery_kiln: 'sel_storehouse',
  irrigation_sluice: 'sel_field',
  watermill: 'sel_farmstead',
  chariot_stable: 'sel_stable',
  chariot_yard: 'sel_stable',
  siege_workshop: 'sel_barracks',
  siege_tank_factory: 'sel_barracks',
  drone_hangar: 'sel_barracks',
  military_airfield: 'sel_barracks',
  gunsmith_armory: 'sel_metal',
  watchtower: 'sel_tower',
  watch_tower: 'sel_tower',
  gatehouse: 'sel_tower',
  palisade_gate: 'sel_tower',
  palisade_wall: 'sel_tower',
  mudbrick_wall: 'sel_tower',
  stone_wall: 'sel_tower',
  wall_gate: 'sel_tower',
  castle: 'sel_tower',
  air_defense_turret: 'sel_tower',
  missile_silo: 'sel_tower',
  research_hall: 'sel_temple',
  monastery: 'sel_temple',
  shipyard: 'sel_dock',
  river_port: 'sel_dock',
  dock: 'sel_dock',
  market: 'sel_market',
  singularity_core_site: 'sel_wonder',
  wonder_pyramids: 'sel_wonder',
  wonder_colossus: 'sel_wonder',
  wonder_colosseum: 'sel_wonder',
  wonder_terracotta_army: 'sel_wonder',
  wonder_versailles: 'sel_wonder',
  wonder_supercollider: 'sel_wonder',
});

/** Small, high-frequency set preloaded on first user gesture so early taps are instant. */
export const CORE_PRELOAD_GROUPS = Object.freeze([
  'chop',
  'mine',
  'build',
  'forage',
  'farm',
  'melee',
  'arrow',
  'spear',
  'sel_tree',
  'sel_stone',
  'sel_metal',
  'sel_fruit',
  'sel_civ_center',
  'sel_house',
  'sel_barracks',
]);

/** Map a simulated or ambient animal species + activity to its SoundGroup id. */
export function animalSoundGroup(species, activity) {
  const s = String(species || '').toLowerCase();
  const a = String(activity || 'call').toLowerCase();
  if (s === 'lion' || s === 'lioness' || s === 'cub') {
    if (a === 'attack' || a === 'roar') return 'animal_lion_attack';
    if (a === 'stalk' || a === 'chase') return 'animal_bigcat_stalk';
    if (a === 'rest') return 'animal_bigcat_purr';
    return 'animal_bigcat_stalk';
  }
  if (s === 'tiger' || s === 'tigress') {
    if (a === 'attack' || a === 'roar') return 'animal_tiger_attack';
    if (a === 'stalk' || a === 'chase') return 'animal_bigcat_stalk';
    if (a === 'rest') return 'animal_bigcat_purr';
    return 'animal_bigcat_stalk';
  }
  if (s === 'deer' || s === 'fawn' || s === 'elk' || s === 'stag') {
    return (a === 'flee' || a === 'alert' || a === 'attack') ? 'animal_deer_alert' : 'animal_deer_call';
  }
  if (s === 'antelope' || s === 'impala' || s === 'gazelle') return 'animal_deer_alert';
  if (s === 'moose') return 'animal_deer_call';
  if (s === 'boar' || s === 'pig' || s === 'piglet') return 'animal_boar';
  if (s === 'wolf') return 'animal_wolf';
  if (s === 'dog') return 'animal_dog';
  if (s === 'mammoth' || s === 'elephant') return 'animal_mammoth';
  if (s === 'ox' || s === 'cow' || s === 'bison' || s === 'cattle') return 'animal_ox';
  if (s === 'horse' || s === 'pony') return (a === 'flee' || a === 'chase' || a === 'run') ? 'animal_horse_gallop' : 'animal_horse_neigh';
  if (s === 'sheep' || s === 'goat') return 'animal_sheep';
  if (s === 'snake') return 'animal_snake';
  if (s === 'crocodile' || s === 'alligator') return 'animal_crocodile';
  if (s === 'peacock') return 'animal_peacock';
  if (s === 'hyena') return 'animal_hyena';
  if (s === 'monkey' || s === 'ape' || s === 'gibbon') return 'animal_monkey';
  if (s === 'vulture' || s === 'eagle' || s === 'hawk' || s === 'bird') return 'animal_raptor';
  return null;
}
