// Equipment variants share the original skeleton, never the mutable inventory. Only visible
// differences go into frame keys; a missing inventory means a legacy, already armed unit.
import { art, recolour } from './art.js';
import { CHARACTERS } from './character.js';
import { STANCE, WIDE } from './clips.js';
import { canvasSize } from './geometry.js';
import { TOOLS } from './tools.js';
import {
  ARMOR_CHEST,
  HELMETS,
  drawWarbow,
  drawRecurveBow,
  gladiusShape,
  greatswordShape,
  halberdShape,
  ironSpearShape,
  ironTool,
  longswordShape,
  maceShape,
  scholarStaffShape,
  smithHammerShape,
} from './eraPalette.js';
import { applyLateOutfit, LATE_CHEST } from './lateOutfits.js';
import { guns } from './gunTable.js';

const AGE_TAG = { 0: 'stone', 1: 'bronze', 2: 'iron', 3: 'medieval', 4: 'gunpowder', 5: 'industrial', 6: 'modern', 7: 'singularity' };

export function outfitKey(kind, era, unit, pose) {
  const eq = unit?.equipment;
  const ageIdx = Number.isInteger(era) && era >= 0 && era <= 7 ? era : 0;
  const age = AGE_TAG[ageIdx];
  const bronze = ageIdx === 1;
  const iron = ageIdx === 2;
  const medieval = ageIdx === 3;
  const late = iron || medieval;

  if (unit?.typeId === 'scholar') {
    if (ageIdx >= 4) return 'scribe_' + (ageIdx === 4 ? 'gunpowder' : ageIdx === 5 ? 'industrial' : ageIdx === 6 ? 'modern' : 'ai');
    if (iron) return 'scribe_iron';
    if (medieval) return 'scribe_med';
    return 'scribe';
  }

  const worker = kind === 'villager' || kind === 'villager_f';
  let gear = '', vest = '';

  if (worker) {
    if (eq && !eq.tool && ['idle', 'walk', 'hit', 'death'].includes(pose)) gear = 'empty';
    else if (eq?.tool === 'tool_precision_machined' && pose !== 'haul' && pose !== 'forage') gear = 'irontool';
    else if (eq?.tool === 'tool_iron_implements' && pose !== 'haul' && pose !== 'forage') gear = 'irontool';
    else if (eq?.tool === 'tool_bronze_picks' && pose !== 'haul' && pose !== 'forage') gear = 'pick';
    else if (eq?.tool === 'tool_flint_scrapers' && ['idle', 'walk', 'hit', 'death'].includes(pose)) gear = 'flint';
    else if (!eq && late && pose !== 'haul' && pose !== 'forage') gear = 'irontool';
  } else if (kind === 'clubman' || kind === 'spearman' || kind === 'stone_age_archer') {
    if (eq) {
      if (eq.weapon === 'wpn_wooden_club') gear = 'wood';
      else if (eq.weapon === 'wpn_bronze_khopesh') gear = 'blade';
      else if (eq.weapon === 'wpn_iron_gladius') gear = 'gladius';
      else if (eq.weapon === 'wpn_steel_longsword') gear = 'longsword';
      else if (eq.weapon === 'wpn_wooden_spear') gear = 'point';
      else if (eq.weapon === 'wpn_bronze_spear') gear = 'socket';
      else if (eq.weapon === 'wpn_iron_sarissa') gear = 'sarissa';
      else if (eq.weapon === 'wpn_steel_halberd') gear = 'halberd';
      else if (eq.weapon === 'wpn_composite_recurve_bow') gear = 'recurve';
      else if (eq.weapon === 'wpn_steel_crossbow_warbow') gear = 'warbow';
      else if (eq.weapon !== 'wpn_flint_club' && eq.weapon !== 'wpn_self_bow') gear = 'fists';
      if (eq.armor === 'arm_steel_plate') vest = 'plate';
      else if (eq.armor === 'arm_iron_mail') vest = 'mail';
      else if (eq.armor === 'arm_bronze_scale') vest = 'scale';
      else if (eq.armor === 'arm_woven_hide') vest = 'hide';
    } else if (bronze && kind !== 'stone_age_archer') {
      gear = kind === 'clubman' ? 'blade' : 'socket';
    } else if (late) {
      if (kind === 'clubman') { gear = medieval ? 'mace' : 'gladius'; vest = medieval ? 'brigandine' : 'mail'; }
      else if (kind === 'spearman') { gear = medieval ? 'halberd' : 'sarissa'; vest = medieval ? 'plate' : 'mail'; }
      else if (kind === 'stone_age_archer') { gear = medieval ? 'warbow' : 'recurve'; vest = medieval ? 'regimental' : 'mail'; }
    }
  } else if (kind === 'pikeman') {
    if (eq?.weapon === 'wpn_steel_halberd') gear = 'halberd';
    else if (eq?.weapon === 'wpn_iron_sarissa') gear = 'sarissa';
    else if (medieval && !eq) gear = 'halberd';
    if (eq?.armor === 'arm_steel_plate') vest = 'plate';
    else if (eq?.armor === 'arm_iron_mail') vest = 'mail';
    else if (medieval && !eq) vest = 'plate';
  } else if (kind === 'general') {
    if (eq?.weapon === 'wpn_steel_longsword' || (medieval && !eq)) gear = 'longsword';
    if (eq?.armor === 'arm_steel_plate' || (medieval && !eq)) vest = 'plate';
  } else if (kind === 'champion') {
    if (eq?.weapon === 'wpn_iron_gladius') gear = 'gladius';
    if (eq?.armor === 'arm_iron_mail') vest = 'mail';
  } else if (kind === 'skirmisher') {
    if (eq?.armor === 'arm_bronze_scale') vest = 'scale';
    else if (eq?.armor === 'arm_iron_mail') vest = 'mail';
    else if (eq?.armor === 'arm_steel_plate') vest = 'plate';
    if (medieval && !gear && !vest) return 'medieval--brigandine';
  } else if (kind === 'crossbowman') {
    if (eq?.armor === 'arm_steel_plate') vest = 'plate';
  } else if (kind === 'iron_smith') {
    if (ageIdx >= 4) return age + '-irontool-';
    if (medieval) return 'medieval-irontool-';
    return '';
  } else if (kind === 'hand_cannoneer' && eq?.weapon === 'wpn_flintlock_musket') {
    gear = 'flintlock';
  } else if (ageIdx >= 4) {
    if (kind === 'musketeer' || kind === 'rifleman' || kind === 'sniper' || kind === 'machine_gunner' || kind === 'commando' || kind === 'rail_sniper') {
      if (eq?.weapon === 'wpn_flintlock_musket') gear = 'flintlock';
      else if (eq?.weapon === 'wpn_rifled_minie') gear = 'minie';
      else if (eq?.weapon === 'wpn_telescopic_rifle') gear = 'scoped';
      else if (eq?.weapon === 'wpn_automatic_rifle') gear = 'auto';
      else if (eq?.weapon === 'wpn_em_rail_rifle') gear = 'rail';
    }
    if (eq?.clothes === 'clo_exo_underlayer') vest = 'exo_suit';
    else if (eq?.clothes === 'clo_tactical_fatigues') vest = 'tactical';
    else if (eq?.clothes === 'clo_power_loom_uniform') vest = 'power_loom';
    else if (eq?.clothes === 'clo_tailored_regimental_coat') vest = 'regimental_coat';
    const alwaysEra = ['general', 'spy', 'monk', 'pikeman', 'skirmisher', 'champion', 'crossbowman', 'hand_cannoneer'].includes(kind);
    return (vest || gear) ? [age, gear, vest].join('-') : (alwaysEra ? [age, '', ''].join('-') : '');
  } else {
    return '';
  }

  if (!vest) {
    if (eq?.clothes === 'clo_exo_underlayer') vest = 'exo_suit';
    else if (eq?.clothes === 'clo_tactical_fatigues') vest = 'tactical';
    else if (eq?.clothes === 'clo_power_loom_uniform') vest = 'power_loom';
    else if (eq?.clothes === 'clo_tailored_regimental_coat') vest = 'regimental';
    else if (eq?.clothes === 'clo_legion_wool_tunic') vest = 'legion';
    else if (eq?.clothes === 'clo_padded_bronze_gambeson') vest = 'padded';
    else if (eq?.clothes === 'clo_woven_linen_tunic') vest = 'linen';
    else if (eq?.clothes === 'clo_cured_hide_tunic') vest = 'tunic';
    else if (!eq && worker && iron) vest = 'legion';
    else if (!eq && worker && medieval) vest = 'regimental';
  }

  const showEra = bronze || late || ageIdx >= 4;
  return showEra || gear || vest ? [age, gear, vest].join('-') : '';
}

// Profiles are sampled in grip space, so the same edge tracks the hand throughout
// a stroke, on the march, and after the weapon falls to the ground.
function hardwood(x, y, light) {
  const ch = TOOLS.club.shape(x, y, light);
  if (!ch) return null;
  if (y > 4 && y < 7) return y < 5 ? 'l' : 'r';
  return ({ H: 's', G: 'b', g: 'm' })[ch] || ch;
}
function khopesh(x, y, light) {
  if (y < -5 || y > 21) return null;
  if (y <= 4) return Math.abs(x) > 1.5 ? null : y < -3 ? 'y' : 'm';
  if (y < 6) return Math.abs(x) <= 3 ? 'j' : null;
  const t = Math.max(0, (y - 9) / 12), offset = x + 5 * Math.sin(t * 2.3);
  const half = 1.25 + 2 * Math.sin(t * Math.PI) - t;
  if (Math.abs(offset) > half) return null;
  return offset < -half + 1 ? 'w' : offset * light < 0 ? 'y' : offset > half - 1 ? 'J' : 'j';
}
function spear(metal) {
  return (x, y, light) => {
    if (y < -22 || y > 24.5) return null;
    const a = Math.abs(x);
    if (!metal) {
      if (a > Math.min(1.35, (25 - y) * 0.24)) return null;
      return y > 19 ? 'h' : y > 14 ? 'm' : x < 0 ? 's' : 'r';
    }
    if (y < 11) return a > 1.1 ? null : x < 0 ? 'b' : 'm';
    if (y < 14) return a <= 1.6 ? (y < 12 ? 'y' : 'J') : null;
    const half = Math.min(1.5 + (y - 14) * 0.85, (25 - y) * 0.42);
    if (a > half) return null;
    return x * light < -half + 1 ? 'w' : a < 0.55 ? 'J' : x * light < 0 ? 'y' : 'j';
  };
}
function cast(tool) {
  return { ...tool, shape(x, y, light) {
    const ch = tool.shape(x, y, light);
    return ({ H: 'y', G: 'j', g: 'J' })[ch] || ch;
  } };
}
function scraper(x, y) {
  if (y < -3 || y > 10 || Math.abs(x) > Math.min(3, (11 - y) * 0.46)) return null;
  return y < 3 ? 'r' : x < -1 ? 'w' : x < 1 ? 'H' : 'G';
}

const guard = { rh: [6, 8, 20], lh: [4, -9, 19], walkLeft: [-8, 18], aim: [0, 0, 1] };
const punch = { feet: STANCE, frames: [
  { drop: 2, rh: [8, 8, 26], lh: [10, -6, 25] },
  { drop: 3, twist: -20, rh: [4, 8, 26], lh: [13, -5, 25] },
  { drop: 4, lean: -2, hip: -1, twist: -32, rh: [1, 9, 24], lh: [10, -6, 26] },
  { drop: 2, lean: 3, hip: 1, twist: 15, rh: [13, 7, 25], lh: [6, -8, 24] },
  { drop: 3, lean: 7, hip: 3, twist: 40, rh: [21, 4, 27], lh: [4, -8, 22] },
  { drop: 3, lean: 3, hip: 1, twist: 12, rh: [11, 6, 25], lh: [6, -7, 26] },
] };
const slash = { tool: 'blade', feet: WIDE, effect: 'spark', frames: [
  { drop: 1, rh: [8, 10, 24], aim: [0.4, 0, 0.85], lh: [8, -8, 21] },
  { drop: 3, twist: -35, rh: [1, 12, 28], aim: [-0.5, 0.1, 0.8], lh: [11, -5, 24] },
  { drop: 2, lean: -2, twist: -45, rh: [-2, 10, 34], aim: [-0.85, 0.4, 0.45], lh: [11, -6, 26] },
  { drop: 1, lean: 3, twist: 10, rh: [13, 8, 32], aim: [0.7, 0.4, 0.5], lh: [3, -9, 22] },
  { drop: 4, lean: 6, hip: 3, twist: 38, rh: [17, 2, 24], aim: [1, -0.32, -0.12], lh: [-5, -10, 21] },
  { drop: 3, lean: 4, hip: 2, twist: 30, rh: [12, 1, 21], aim: [0.8, -0.3, -0.55], lh: [0, -11, 22] },
] };

const vestRows = {
  scale: art(`
    .jjyjjyjjJ.
    yJjyJjyJjJm
    JjjJjjJjjJm
    jyJjyJjyJjm
    jJjjJjjJjJm
    yJjyJjyJjJm
    JjjJjjJjjJm
    jyJjyJjyJjm
    .hmmmyymhh.`),
  hide: art(`
    .lsssbbbr.
    lsrrrssbrr
    ssrrbbssrm
    sbrbbrrsrm
    brrbrbbbrm
    sbbrrbrrrm
    sbrbrrbrrm
    bbrbbrbrrm
    .mmmyymmh.`),
  mail: ARMOR_CHEST.mail,
  plate: ARMOR_CHEST.plate,
  dark_plate: ARMOR_CHEST.dark_plate,
  brigandine: ARMOR_CHEST.brigandine,
  legion: ARMOR_CHEST.legion,
  regimental: ARMOR_CHEST.regimental,
  regimental_coat: LATE_CHEST.regimental_coat,
  power_loom: LATE_CHEST.power_loom,
  tactical: LATE_CHEST.tactical,
  exo_suit: LATE_CHEST.exo_suit,
};
const cap = art(`
  ....yyyj....
  ..wyjjjjJJ..
  .wyjjyjJJJm.
  .yjjjyjJJJm.
  yjjjjyjJJJJm
  mmmmjyjmmmmm
  uTTTTyTTTttt`);
const headcloth = art(`
  ...wwwHHG...
  .wwwwHHHGG..
  .wHHGGGGggg.
  uuTTTTTTtttt`);
const dirs = ['S', 'SW', 'W', 'NW', 'N'];
function layer(on, rows, top, left) {
  const rowMap = typeof rows === 'object' && !Array.isArray(rows)
    ? rows
    : Object.fromEntries(dirs.map(dir => [dir, rows]));
  return { on, after: on === 'chest' ? 'torso' : on === 'waist' ? 'kilt' : on, top, name: on === 'head' ? 'head' : 'torso',
    rows: rowMap, left: Object.fromEntries(dirs.map(dir => [dir, left])) };
}

export function dressed(base, outfit) {
  const [age, gear, vest] = outfit.split('-');
  const c = { ...base, clips: { ...base.clips }, tools: { ...base.tools }, layers: [...base.layers] };

  // Scholar variants
  if (age === 'scribe') {
    c.layers.push(layer('head', headcloth, -1, -1));
    c.layers.push(layer('waist', art(`wwllHGGg\nwlJJJJGg\nwlHHHHGg\nwlJJHHGg\nwlHHHHGg\nwwllHGGg`), -6, -3));
    return c;
  }
  if (age === 'scribe_iron') {
    c.layers.push(layer('head', HELMETS.laurel, -1, -1));
    c.layers.push(layer('chest', art(`
      .VwwTTTwwV.
      VwwyTTTywwV
      wwVTyyTVwww
      .wwVTTVww..
      ..yTTTTy...`), 3, -5));
    c.layers.push(layer('waist', art(`VVwwTTwwV\nVwwyTTywV\nwwVTTTTVw\nwwVVTTVVw\nyyyTTTTyy`), -6, -4));
    c.tools.stick = { shape: scholarStaffShape, head: 21, reach: 26 };
    return c;
  }
  if (age === 'scribe_gunpowder' || age === 'scribe_industrial' || age === 'scribe_modern' || age === 'scribe_ai') {
    return applyLateOutfit(c, age, gear, vest);
  }
  if (age === 'scribe_med') {
    c.layers.push(layer('head', art(`
      ..DDLLDD...
      .DDLLLLDD..
      .DDTTTTDD..
      ..yYYYYy...`), -2, -1));
    c.layers.push(layer('chest', art(`
      .DDyLLyDD.
      DDLLLLLLDD
      DDLLyyLLDD
      DDLLTTLLDD
      .yYYYYYYy.`), 3, -5));
    c.layers.push(layer('waist', art(`DDLLTTLLD\nDDLLTTLLD\nDDLLTTLLD\nDDyyTTyyD\nLLDDTTDDL`), -6, -4));
    c.tools.stick = { shape: scholarStaffShape, head: 21, reach: 26 };
    return c;
  }

  // Bronze Age baseline (preserved verbatim!)
  if (age === 'bronze') {
    if (c.kilt) c.kilt = recolour(c.kilt, { g: 'H', k: 'G', b: 'w', r: 'H', m: 'g' });
    c.layers.push(layer('chest', art(`uTTTTTTTTtt\n.wwllyyHHG.\n....jjj....`), 3, -5));
  }

  // Iron & Classical Era 2 base polish (ZERO fixed bright red!)
  if (age === 'iron' && (c.kind === 'clubman' || c.kind === 'spearman' || c.kind === 'stone_age_archer' || c.kind === 'villager' || c.kind === 'villager_f')) {
    if (c.kilt) c.kilt = recolour(c.kilt, { g: 'T', k: 't', b: 'u', r: 'T', m: 't' });
    if (c.kind === 'clubman') c.layers.push(layer('head', HELMETS.galea, -4, -1));
    else if (c.kind === 'spearman') c.layers.push(layer('head', HELMETS.spangen, 4, -1));
    else if (c.kind === 'stone_age_archer') c.layers.push(layer('head', HELMETS.spangen, -2, -1));
  }

  // Medieval Era 3 base polish on returning rigs
  if (age === 'medieval' && (c.kind === 'clubman' || c.kind === 'spearman' || c.kind === 'stone_age_archer' || c.kind === 'pikeman' || c.kind === 'general' || c.kind === 'skirmisher')) {
    if (c.kilt) c.kilt = recolour(c.kilt, { g: 'T', k: 't', b: 'u', r: 'T', m: 't' });
    if (c.kind === 'clubman') {
      // Open nasal cap + brown leather brigandine (distinct from dark-plate champion & gilded general!)
      c.layers.push(layer('head', HELMETS.nasal_cap, -3, -1));
    } else if (c.kind === 'spearman') {
      c.layers.push(layer('head', HELMETS.kettle, 4, -1));
    } else if (c.kind === 'stone_age_archer') {
      c.layers.push(layer('head', HELMETS.kettle, -2, -1));
    } else if (c.kind === 'pikeman') {
      c.layers.push(layer('head', HELMETS.kettle, -1, -1));
    } else if (c.kind === 'general') {
      // Tall-plumed gilded knight helm (directional smooth back in NW/N!)
      c.layers.push(layer('head', HELMETS.knight_helm, -2, 0));
    } else if (c.kind === 'skirmisher') {
      // Steel kettle helm + heater shield + team-pennant javelins (distinct from Iron Age!)
      c.layers.push(layer('head', HELMETS.kettle, -1, -1));
      c.shield = 'heater';
      c.weapon = 'javelin';
      c.tools.javelin = c.tools.javelin_pennant;
      c.legs = { thigh: { from: 0, to: 0.95, tones: 'uTt' }, shin: { from: 0.25, to: 1, tones: 'mhh' } };
    }
  }

  // Chest armor & clothing overlays
  if (vest) {
    const cloth = vestRows[vest] || recolour(vestRows.hide, vest === 'padded'
      ? { s: 'u', r: 't', b: 'T', l: 'w' } : vest === 'linen' ? { l: 'w', s: 'w', b: 'H', r: 'G', m: 'g' } : { r: 'k', s: 'a' });
    c.layers.push(layer('chest', cloth, 4, -5));
    if (vest === 'scale') {
      if (gear !== 'fists') c.shield = 'scale';
      c.layers.push(layer('head', cap, c.kind === 'spearman' ? 2 : -3, -1));
    } else if (vest === 'hide') {
      if (gear !== 'fists') c.shield = 'hide';
    } else if (vest === 'mail') {
      if (c.kind === 'clubman' || c.kind === 'spearman') {
        c.arms = {
          ...c.arms,
          left: { upper: { from: 0, to: 0.72, tones: 'vNI' }, fore: { from: 0.35, to: 0.85, tones: 'rrm' } },
          right: { upper: { from: 0, to: 0.72, tones: 'vNI' }, fore: { from: 0.35, to: 0.85, tones: 'rrm' } },
        };
        c.legs = { thigh: { from: 0, to: 0.9, tones: 'uTt' }, shin: { from: 0.3, to: 1, tones: 'vNI' } };
      }
      if (gear !== 'fists' && c.kind === 'clubman') { c.shield = 'scutum'; c.shieldOnBack = false; }
      else if (gear !== 'fists' && c.kind === 'spearman') { c.shield = 'round_iron'; c.shieldOnBack = false; }
      else if (gear !== 'fists' && c.kind === 'champion') { c.shield = null; }
    } else if (vest === 'brigandine') {
      if (c.kind === 'clubman') {
        c.arms = {
          ...c.arms,
          left: { upper: { from: 0, to: 0.9, tones: 'brm' }, fore: { from: 0.3, to: 0.9, tones: 'gkk' } },
          right: { upper: { from: 0, to: 0.9, tones: 'brm' }, fore: { from: 0.3, to: 0.9, tones: 'gkk' } },
        };
        c.legs = { thigh: { from: 0, to: 0.95, tones: 'uTt' }, shin: { from: 0.2, to: 1, tones: 'mhh' } };
        if (gear !== 'fists') { c.shield = 'buckler'; c.shieldOnBack = false; }
      }
    } else if (vest === 'plate') {
      if (c.kind === 'clubman' || c.kind === 'spearman' || c.kind === 'pikeman' || c.kind === 'general') {
        c.arms = {
          ...c.arms,
          left: { upper: { from: 0, to: 0.95, tones: 'vNI' }, fore: { from: 0, to: 0.95, tones: 'vNI' } },
          right: { upper: { from: 0, to: 0.95, tones: 'vNI' }, fore: { from: 0, to: 0.95, tones: 'vNI' } },
        };
        c.legs = { thigh: { from: 0, to: 0.95, tones: c.kind === 'pikeman' ? 'uTt' : 'vNI' }, shin: { from: 0, to: 0.95, tones: 'vNI' } };
      }
      if (gear !== 'fists' && c.kind === 'general') {
        c.shield = 'kite';
        c.shieldOnBack = false;
      } else if (gear !== 'fists' && c.kind === 'clubman') {
        c.shield = 'buckler';
        c.shieldOnBack = false;
      }
      if (c.kind === 'clubman' && age !== 'medieval') c.layers.push(layer('head', HELMETS.nasal_cap, -3, -1));
      if (c.kind === 'spearman' && age !== 'medieval') c.layers.push(layer('head', HELMETS.kettle, 4, -1));
    }
  }

  // Weapons & tools
  if (gear === 'fists' || gear === 'empty') {
    c.weapon = null;
    c.rest = guard;
    c.clips.idle = { cycle: 'idle' };
    c.clips.walk = { cycle: 'walk' };
    c.clips.attack = punch;
    c.clips.hit = { ...CHARACTERS.get('clubman').clips.hit, tool: null };
    if (c.kind === 'stone_age_archer') c.layers = c.layers.filter(l => !l.quiver);
    if (c.clips.gather) c.clips.gather = CHARACTERS.get('villager').clips.forage;
  } else if (gear === 'wood' || gear === 'blade' || gear === 'gladius' || gear === 'longsword' || gear === 'mace') {
    const club = CHARACTERS.get('clubman');
    if (gear === 'wood' || gear === 'blade') {
      c.weapon = gear === 'blade' ? 'blade' : 'club';
      c.rest = club.rest;
      c.clips.idle = club.clips.idle;
      c.clips.walk = club.clips.walk;
      c.clips.hit = { ...club.clips.hit, tool: c.weapon };
      c.clips.attack = gear === 'blade' ? slash : club.clips.attack;
      if (c.clips.gather) c.clips.gather = CHARACTERS.get('villager').clips.forage;
      c.tools.club = { ...club.tools.club, shape: hardwood };
      c.tools.blade = { shape: khopesh, head: 16, lyingRaise: 5 };
    } else if (c.kind === 'general') {
      const wName = gear === 'longsword' ? 'longsword' : 'sword';
      c.weapon = wName;
      c.tools.sword = { shape: gladiusShape, head: 17, reach: 26, lyingRaise: 3 };
      c.tools.longsword = { shape: longswordShape, head: 21, reach: 28, lyingRaise: 3 };
      c.clips.attack = { ...c.clips.attack, tool: wName };
      c.clips.hit = { ...c.clips.hit, tool: wName };
    } else if (c.kind === 'champion') {
      // Champion always wields massive two-handed greatsword (or gladius variant if equipped)
      const wName = gear === 'gladius' ? 'gladius' : 'greatsword';
      c.weapon = wName;
      c.tools.gladius = { shape: gladiusShape, head: 17, reach: 26, lyingRaise: 3 };
      c.tools.greatsword = { shape: greatswordShape, head: 26, reach: 35, lyingRaise: 3 };
      c.clips.attack = { ...c.clips.attack, tool: wName };
      c.clips.hit = { ...c.clips.hit, tool: wName };
    } else {
      c.weapon = gear;
      c.size = canvasSize(112, 76);
      c.rest = club.rest;
      c.clips.idle = club.clips.idle;
      c.clips.walk = club.clips.walk;
      c.clips.hit = { ...club.clips.hit, tool: gear };
      c.clips.attack = gear === 'mace' ? { ...club.clips.attack, tool: 'mace', effect: 'spark' } : { ...slash, tool: gear };
      if (c.clips.gather) c.clips.gather = CHARACTERS.get('villager').clips.forage;
      c.tools.mace = { shape: maceShape, head: 14, reach: 24, lyingRaise: 3 };
      c.tools.gladius = { shape: gladiusShape, head: 17, reach: 26, lyingRaise: 3 };
      c.tools.longsword = { shape: longswordShape, head: 21, reach: 28, lyingRaise: 3 };
    }
  } else if (gear === 'point' || gear === 'socket' || gear === 'sarissa' || gear === 'halberd') {
    if (gear === 'point' || gear === 'socket') {
      c.tools.spear = { ...c.tools.spear, shape: spear(gear === 'socket') };
    } else if (gear === 'sarissa') {
      const key = c.kind === 'pikeman' ? 'pike' : 'spear';
      c.tools[key] = { ...c.tools[key], shape: ironSpearShape(c.kind === 'pikeman'), head: c.kind === 'pikeman' ? 25 : 22, reach: 33 };
    } else if (gear === 'halberd') {
      const key = c.kind === 'pikeman' ? 'pike' : 'spear';
      if (c.kind === 'spearman') c.size = canvasSize(136, 84);
      c.tools[key] = { ...c.tools[key], shape: halberdShape, head: 22, reach: 33 };
    }
  } else if (gear === 'recurve') {
    c.tools.bow = { ...c.tools.bow, draw: drawRecurveBow, head: 11 };
  } else if (gear === 'warbow') {
    c.tools.bow = { ...c.tools.bow, draw: drawWarbow, head: 12 };
  } else if (gear === 'pick' || gear === 'flint' || gear === 'irontool') {
    if (c.kind === 'iron_smith') {
      // Iron and Medieval smith keeps the master-smith look; late ages get costumes in lateOutfits.js.
      if (age === 'iron' || age === 'medieval') {
        c.layers.push(layer('head', HELMETS.kettle, -1, -1));
        c.layers.push(layer('chest', ARMOR_CHEST.mail, 3, -5));
        c.arms = {
          left: { upper: { from: 0, to: 0.45, tones: 'uTt' }, fore: { from: 0.25, to: 0.95, tones: 'vNI' } },
          right: { upper: { from: 0, to: 0.45, tones: 'uTt' }, fore: { from: 0.25, to: 0.95, tones: 'vNI' } },
        };
        c.legs = { thigh: { from: 0, to: 0.95, tones: 'uTt' }, shin: { from: 0.2, to: 1.0, tones: 'vNI' } };
        c.tools.hammer = { shape: smithHammerShape, head: 12, reach: 24, lyingRaise: 2.5 };
        return c;
      }
    } else {
      c.weapon = gear === 'irontool' ? 'axe' : gear;
      c.tools.flint = { shape: scraper, head: 7 };
      c.clips.hit = { ...c.clips.hit, tool: c.weapon };
      if (gear === 'pick') {
        for (const name of ['axe', 'pick', 'hoe', 'hammer']) c.tools[name] = cast(TOOLS[name]);
      } else if (gear === 'irontool') {
        for (const name of ['axe', 'pick', 'hoe', 'hammer']) c.tools[name] = ironTool(name);
      }
    }
  }
  if (gear === 'flintlock' && guns.musket) c.tools.gun = guns.musket;
  else if (gear === 'minie' && guns.rifle) c.tools.gun = guns.rifle;
  else if (gear === 'scoped' && guns.telescopic_rifle) c.tools.gun = guns.telescopic_rifle;
  else if (gear === 'auto' && guns.heavy_mg) c.tools.gun = guns.heavy_mg;
  else if (gear === 'rail' && guns.railgun) c.tools.gun = guns.railgun;
  if (gear === 'flintlock' && c.kind === 'hand_cannoneer' && guns.musket) {
    c.tools.handgonne = guns.musket;
  }
  if (age === 'gunpowder' || age === 'industrial' || age === 'modern' || age === 'singularity') {
    applyLateOutfit(c, age, gear, vest);
  }
  return c;
}
