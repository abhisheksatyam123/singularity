/**
 * Tiered Weapons, Armor & Worker Tools Catalog.
 *
 * Pure static config (zero DOM, zero simulation imports).
 * Decouples equipment tiers from base unit archetypes so early-era units
 * (archers, infantry, cavalry, firearms, armor, ships, workers) start with
 * inferior gear and automatically upgrade as better technologies are researched.
 */

const ERA_CRAFT_TIER = Object.freeze({
  stone_age: 0,
  bronze_age: 1,
  iron_classical: 2,
  medieval_feudal: 3,
  gunpowder_maritime: 4,
  industrial_steam: 5,
  modern_information: 6,
  ai_singularity: 7,
});

function deriveCraftRecipe(item) {
  if (item.craftRecipe) return item.craftRecipe;
  const e = ERA_CRAFT_TIER[item.eraId] ?? 0;
  let inputs;
  let buildings;
  if (item.kind === 'clothes') {
    if (e === 0) { inputs = { food: 8, wood: 4 }; buildings = ['armory_workshop', 'civic_center', 'barracks']; }
    else if (e === 1) { inputs = { food: 10, wood: 6, gold: 4 }; buildings = ['armory_workshop', 'bronze_smithy', 'market']; }
    else if (e <= 3) { inputs = { food: 12, iron: 4, gold: 8 }; buildings = ['barracks', 'market', 'blacksmith']; }
    else if (e <= 5) { inputs = { food: 14, iron: 6, gold: 12 }; buildings = ['barracks', 'gunsmith_armory', 'market']; }
    else if (e === 6) { inputs = { oil: 8, iron: 8, gold: 16 }; buildings = ['barracks', 'gunsmith_armory']; }
    else { inputs = { iron: 12, compute: 10, gold: 22 }; buildings = ['drone_hangar', 'barracks']; }
  } else if (item.kind === 'armor') {
    if (e === 0) { inputs = { wood: 8, food: 4 }; buildings = ['armory_workshop', 'barracks', 'civic_center']; }
    else if (e === 1) { inputs = { stone: 10, wood: 6 }; buildings = ['armory_workshop', 'bronze_smithy', 'barracks']; }
    else if (e === 2) { inputs = { iron: 14, wood: 4 }; buildings = ['blacksmith', 'barracks']; }
    else if (e <= 4) { inputs = { iron: 20, gold: 8 }; buildings = ['blacksmith', 'castle', 'barracks']; }
    else if (e === 5) { inputs = { iron: 26, gold: 12 }; buildings = ['siege_tank_factory', 'blacksmith', 'barracks']; }
    else if (e === 6) { inputs = { iron: 28, oil: 16, gold: 18 }; buildings = ['siege_tank_factory', 'gunsmith_armory']; }
    else { inputs = { iron: 32, compute: 20, gold: 26 }; buildings = ['drone_hangar', 'siege_tank_factory']; }
  } else if (item.kind === 'tool') {
    if (e === 0) { inputs = { wood: 6, stone: 4 }; buildings = ['armory_workshop', 'civic_center', 'lumber_camp']; }
    else if (e === 1) { inputs = { stone: 8, wood: 6 }; buildings = ['armory_workshop', 'bronze_smithy', 'civic_center']; }
    else if (e <= 3) { inputs = { iron: 10, wood: 6 }; buildings = ['blacksmith', 'civic_center']; }
    else { inputs = { iron: 16, gold: 10 }; buildings = ['blacksmith', 'civic_center']; }
  } else {
    // weapon
    if (item.track === 'bow') {
      if (e <= 1) { inputs = { wood: 14, stone: 4 }; buildings = ['armory_workshop', 'archery_range', 'barracks']; }
      else if (e === 2) { inputs = { wood: 16, iron: 8 }; buildings = ['archery_range', 'barracks', 'chariot_stable']; }
      else { inputs = { wood: 14, iron: 16, gold: 6 }; buildings = ['archery_range', 'blacksmith', 'barracks']; }
    } else if (item.track === 'firearms') {
      if (e <= 4) { inputs = { iron: 16, wood: 8, gold: 8 }; buildings = ['gunsmith_armory', 'barracks']; }
      else if (e === 5) { inputs = { iron: 22, gold: 14 }; buildings = ['gunsmith_armory', 'barracks']; }
      else if (e === 6) { inputs = { iron: 26, oil: 12, gold: 18 }; buildings = ['gunsmith_armory', 'barracks']; }
      else { inputs = { iron: 32, compute: 24, gold: 28 }; buildings = ['drone_hangar', 'gunsmith_armory']; }
    } else if (item.track === 'siege_ordnance') {
      if (e <= 3) { inputs = { wood: 24, iron: 14, stone: 10 }; buildings = ['siege_workshop']; }
      else if (e <= 5) { inputs = { iron: 30, wood: 12, gold: 16 }; buildings = ['siege_workshop', 'siege_tank_factory']; }
      else if (e === 6) { inputs = { iron: 38, oil: 20, gold: 24 }; buildings = ['siege_tank_factory']; }
      else { inputs = { iron: 45, compute: 32, gold: 36 }; buildings = ['drone_hangar', 'siege_tank_factory']; }
    } else if (item.track === 'naval_ordnance') {
      inputs = e <= 2 ? { wood: 20, stone: 8 } : { wood: 20, iron: 18, gold: 12 };
      buildings = ['shipyard', 'dock'];
    } else if (item.track === 'air_ordnance') {
      inputs = e <= 6 ? { iron: 34, oil: 24, gold: 24 } : { iron: 36, compute: 28, gold: 32 };
      buildings = ['military_airfield', 'drone_hangar'];
    } else {
      // melee_shock, polearm, cavalry_arms
      if (e === 0) { inputs = { wood: 8, stone: 4 }; buildings = ['armory_workshop', 'barracks', 'civic_center']; }
      else if (e === 1) { inputs = { stone: 10, wood: 8 }; buildings = ['armory_workshop', 'bronze_smithy', 'barracks', 'chariot_stable']; }
      else if (e === 2) { inputs = { iron: 14, wood: 6 }; buildings = ['blacksmith', 'barracks', 'chariot_stable']; }
      else { inputs = { iron: 20, gold: 10 }; buildings = ['blacksmith', 'barracks', 'chariot_stable', 'castle']; }
    }
  }
  const craftTicks = Math.max(48, 60 + e * 18);
  return { inputs, craftTicks, buildings };
}

const freeze = (list) => Object.freeze(list.map((item) => {
  const recipe = deriveCraftRecipe(item);
  return Object.freeze({
    ...item,
    appliesTo: Object.freeze(item.appliesTo || []),
    stats: Object.freeze(item.stats || {}),
    craftRecipe: Object.freeze({
      inputs: Object.freeze(recipe.inputs),
      craftTicks: recipe.craftTicks,
      buildings: Object.freeze(recipe.buildings),
    }),
  });
}));

export const WEAPON_TRACKS = Object.freeze({
  bow: 'Bows & Arrows',
  melee_shock: 'Clubs, Blades & Swords',
  polearm: 'Spears & Polearms',
  cavalry_arms: 'Chariot & Cavalry Arms',
  firearms: 'Small Arms & Firearms',
  siege_ordnance: 'Siege & Heavy Ordnance',
  naval_ordnance: 'Naval Armaments',
  air_ordnance: 'Aviation & Orbital Munitions',
  armor_infantry: 'Infantry Armor',
  armor_cavalry: 'Mount & Barding Armor',
  armor_vehicle: 'Hull & Composite Armor',
  clothes: 'Clothes & Uniforms',
  worker_tools: 'Harvest & Craft Tools',
});

export const CIV_WEAPONS = freeze([
  // ── Starter Stone-Age Melee Weapon (craftable immediately from raw wood & stone) ──
  {
    id: 'wpn_wooden_club',
    name: 'Hardwood War Club',
    kind: 'weapon',
    track: 'melee_shock',
    tier: 0,
    eraId: 'stone_age',
    techReq: null,
    upgradesFrom: null,
    appliesTo: ['clubman', 'spearman'],
    stats: { attackBonus: 0, armorPiercingBonus: 0 },
    desc: 'Hand-shaped hardwood club crafted from chopped timber and stone — arms initial Stone Age recruits.',
  },

  // ── Manufactured Clothes & Uniforms (boosts base armor, HP & survival) ────
  {
    id: 'clo_cured_hide_tunic',
    name: 'Cured Hide Tunic',
    kind: 'clothes',
    track: 'clothes',
    tier: 1,
    eraId: 'stone_age',
    techReq: null,
    upgradesFrom: null,
    appliesTo: ['villager', 'clubman', 'spearman', 'archer', 'skirmisher'],
    stats: { armorBonus: 1, hpBonus: 6, speedBonus: 0.02 },
    desc: 'Stitched animal hides crafted at camp workshops protect settlers and recruits from claws and weather.',
  },
  {
    id: 'clo_woven_linen_tunic',
    name: 'Woven Fiber Tunic',
    kind: 'clothes',
    track: 'clothes',
    tier: 2,
    eraId: 'stone_age',
    techReq: 'woven_baskets',
    upgradesFrom: 'clo_cured_hide_tunic',
    appliesTo: ['villager', 'clubman', 'spearman', 'archer', 'skirmisher', 'war_chariot'],
    stats: { armorBonus: 2, hpBonus: 10, speedBonus: 0.03 },
    desc: 'Tightly woven plant-fiber garments cushion blows and let troops march longer without fatigue.',
  },
  {
    id: 'clo_padded_bronze_gambeson',
    name: 'Padded Bronze-Age Gambeson',
    kind: 'clothes',
    track: 'clothes',
    tier: 3,
    eraId: 'bronze_age',
    techReq: 'pottery_kilns',
    upgradesFrom: 'clo_woven_linen_tunic',
    appliesTo: ['villager', 'clubman', 'spearman', 'archer', 'skirmisher', 'war_chariot', 'horse_archer', 'camel_rider', 'camel_archer'],
    stats: { armorBonus: 3, hpBonus: 16, speedBonus: 0.03 },
    desc: 'Quilted multi-layer cloth tunics absorb arrow impact and chafe beneath bronze armor.',
  },
  {
    id: 'clo_legion_wool_tunic',
    name: 'Reinforced Legionary Tunic',
    kind: 'clothes',
    track: 'clothes',
    tier: 4,
    eraId: 'iron_classical',
    techReq: 'iron_smelting',
    upgradesFrom: 'clo_padded_bronze_gambeson',
    appliesTo: ['villager', 'clubman', 'spearman', 'pikeman', 'archer', 'skirmisher', 'horse_archer', 'camel_rider', 'camel_archer', 'champion', 'cavalry', 'knight'],
    stats: { armorBonus: 4, hpBonus: 24, speedBonus: 0.04 },
    desc: 'Standardized heavy wool under-tunics and hobnailed sandals sustain long classical campaigns.',
  },
  {
    id: 'clo_tailored_regimental_coat',
    name: 'Tailored Regimental Uniform',
    kind: 'clothes',
    track: 'clothes',
    tier: 5,
    eraId: 'medieval_feudal',
    techReq: 'monastic_orders',
    upgradesFrom: 'clo_legion_wool_tunic',
    appliesTo: ['clubman', 'spearman', 'pikeman', 'archer', 'crossbowman', 'champion', 'cavalry', 'knight', 'hussar', 'paladin', 'hand_cannoneer', 'musketeer', 'grenadier', 'dragoon'],
    stats: { armorBonus: 5, hpBonus: 32, speedBonus: 0.05 },
    desc: 'Guild-woven padded coats and weatherproof cloaks preserve cohesion in harsh weather.',
  },
  {
    id: 'clo_power_loom_uniform',
    name: 'Power-Loom Field Uniform',
    kind: 'clothes',
    track: 'clothes',
    tier: 6,
    eraId: 'industrial_steam',
    techReq: 'mechanized_textiles',
    upgradesFrom: 'clo_tailored_regimental_coat',
    appliesTo: ['musketeer', 'grenadier', 'rifleman', 'dragoon', 'mounted_rifleman', 'sniper', 'machine_gunner'],
    stats: { armorBonus: 6, hpBonus: 42, speedBonus: 0.06 },
    desc: 'Mass-produced durable twill uniforms and greatcoats equip entire industrial armies at low cost.',
  },
  {
    id: 'clo_tactical_fatigues',
    name: 'Synthetic Ballistic Fatigues',
    kind: 'clothes',
    track: 'clothes',
    tier: 7,
    eraId: 'modern_information',
    techReq: 'petrochemicals_plastics',
    upgradesFrom: 'clo_power_loom_uniform',
    appliesTo: ['rifleman', 'sniper', 'machine_gunner', 'flamethrower', 'anti_tank_squad', 'commando', 'mechanized_infantry', 'rail_sniper'],
    stats: { armorBonus: 8, hpBonus: 56, speedBonus: 0.07 },
    desc: 'Flame-retardant polymer-weave combat fatigues and boots shield modern troops from shrapnel.',
  },
  {
    id: 'clo_exo_underlayer',
    name: 'Nanocarbon Exo-Underlayer',
    kind: 'clothes',
    track: 'clothes',
    tier: 8,
    eraId: 'ai_singularity',
    techReq: 'metamaterials_superconductors',
    upgradesFrom: 'clo_tactical_fatigues',
    appliesTo: ['sniper', 'machine_gunner', 'commando', 'mechanized_infantry', 'rail_sniper', 'hover_cavalry'],
    stats: { armorBonus: 12, hpBonus: 85, speedBonus: 0.1 },
    desc: 'Powered metamaterial smart-fabric amplifies endurance, thermal shielding, and trauma mitigation.',
  },

  // ── Worker Tools (Stone -> AI) ────────────────────────────────────────────
  {
    id: 'tool_woven_basket',
    name: 'Woven Gather Basket',
    kind: 'tool',
    track: 'basket',
    tier: 1,
    eraId: 'stone_age',
    techReq: 'woven_baskets',
    upgradesFrom: null,
    appliesTo: ['villager'],
    stats: { carryCapBonus: 8, gatherMultBonus: 0.1 },
    desc: 'Sturdy reed carrying baskets crafted at the Workshop let gatherers haul nearly double raw wood, stone, and food per trip.',
  },
  {
    id: 'tool_flint_scrapers',
    name: 'Flint Blades & Scrapers',
    kind: 'tool',
    track: 'worker_tools',
    tier: 1,
    eraId: 'stone_age',
    techReq: 'flint_tools',
    upgradesFrom: null,
    appliesTo: ['villager'],
    stats: { gatherMultBonus: 0.12 },
    desc: 'Knapped flint hand blades speed up early foraging, skinning, and wood shaping.',
  },
  {
    id: 'tool_stone_axes',
    name: 'Polished Stone Axes',
    kind: 'tool',
    track: 'worker_tools',
    tier: 2,
    eraId: 'stone_age',
    techReq: 'stone_axes',
    upgradesFrom: 'tool_flint_scrapers',
    appliesTo: ['villager'],
    stats: { gatherMultBonus: 0.24 },
    desc: 'Hafted stone axes clear timber and rough-hew logs far faster than bare flint.',
  },
  {
    id: 'tool_bronze_picks',
    name: 'Cast Bronze Picks & Sickles',
    kind: 'tool',
    track: 'worker_tools',
    tier: 3,
    eraId: 'bronze_age',
    techReq: 'bronze_metallurgy',
    upgradesFrom: 'tool_stone_axes',
    appliesTo: ['villager'],
    stats: { gatherMultBonus: 0.38 },
    desc: 'Hardened bronze chisels, picks, and sickles unlock quarry mining and rapid harvests.',
  },
  {
    id: 'tool_iron_implements',
    name: 'Forged Iron Tools & Plows',
    kind: 'tool',
    track: 'worker_tools',
    tier: 4,
    eraId: 'iron_classical',
    techReq: 'iron_smelting',
    upgradesFrom: 'tool_bronze_picks',
    appliesTo: ['villager', 'iron_smith'],
    stats: { gatherMultBonus: 0.55 },
    desc: 'Durable iron axes, mattocks, and plowshares cut heavy soils and dense forests.',
  },
  {
    id: 'tool_precision_machined',
    name: 'Precision Machine Tools',
    kind: 'tool',
    track: 'worker_tools',
    tier: 5,
    eraId: 'industrial_steam',
    techReq: 'machine_tools',
    upgradesFrom: 'tool_iron_implements',
    appliesTo: ['villager', 'iron_smith'],
    stats: { gatherMultBonus: 0.85 },
    desc: 'Lathe-turned interchangeable steel tools accelerate construction and industrial output.',
  },

  // ── Bows & Arrows (Archers start inferior in Bronze, scale through Iron & Medieval) ──
  {
    id: 'wpn_self_bow',
    name: 'Simple Self Bow & Flint Arrows',
    kind: 'weapon',
    track: 'bow',
    tier: 1,
    eraId: 'bronze_age',
    techReq: 'archery_fletching',
    upgradesFrom: null,
    appliesTo: ['archer', 'skirmisher'],
    stats: { attackBonus: 0, rangeBonus: 0, armorPiercingBonus: 0 },
    desc: 'Early wooden self bow with basic fletching — modest draw weight and low armor penetration.',
  },
  {
    id: 'wpn_composite_recurve_bow',
    name: 'Composite Recurve Bow & Iron Bodkins',
    kind: 'weapon',
    track: 'bow',
    tier: 2,
    eraId: 'iron_classical',
    techReq: 'equestrian_archery',
    upgradesFrom: 'wpn_self_bow',
    appliesTo: ['archer', 'horse_archer', 'camel_archer', 'skirmisher'],
    stats: { attackBonus: 4, rangeBonus: 0.6, armorPiercingBonus: 2 },
    desc: 'Laminated horn-and-sinew recurve bows firing iron-tipped bodkin arrows punch deeper at longer range.',
  },
  {
    id: 'wpn_steel_crossbow_warbow',
    name: 'Steel-Prod Crossbow & Heavy Warbow',
    kind: 'weapon',
    track: 'bow',
    tier: 3,
    eraId: 'medieval_feudal',
    techReq: 'steel_crossbows',
    upgradesFrom: 'wpn_composite_recurve_bow',
    appliesTo: ['archer', 'crossbowman', 'horse_archer', 'camel_archer'],
    stats: { attackBonus: 9, rangeBonus: 1.2, armorPiercingBonus: 5 },
    desc: 'High-draw steel crossbows and yew warbows drive heavy bolts straight through iron mail.',
  },

  // ── Melee Infantry Shock Weapons (Clubman / Swordsman / Champion) ─────────
  {
    id: 'wpn_flint_club',
    name: 'Knapped Flint War Club',
    kind: 'weapon',
    track: 'melee_shock',
    tier: 1,
    eraId: 'stone_age',
    techReq: 'flint_tools',
    upgradesFrom: null,
    appliesTo: ['clubman'],
    stats: { attackBonus: 1, armorPiercingBonus: 0 },
    desc: 'Crude stone-studded hardwood club — effective in tribal brawls but weak against metal armor.',
  },
  {
    id: 'wpn_bronze_khopesh',
    name: 'Cast Bronze Shortsword',
    kind: 'weapon',
    track: 'melee_shock',
    tier: 2,
    eraId: 'bronze_age',
    techReq: 'bronze_metallurgy',
    upgradesFrom: 'wpn_flint_club',
    appliesTo: ['clubman'],
    stats: { attackBonus: 4, armorPiercingBonus: 1 },
    desc: 'Balanced cast-bronze cutting blades replace stone clubs across frontline melee infantry.',
  },
  {
    id: 'wpn_iron_gladius',
    name: 'Forged Iron Gladius & Shield Boss',
    kind: 'weapon',
    track: 'melee_shock',
    tier: 3,
    eraId: 'iron_classical',
    techReq: 'iron_smelting',
    upgradesFrom: 'wpn_bronze_khopesh',
    appliesTo: ['clubman', 'champion'],
    stats: { attackBonus: 8, armorPiercingBonus: 2 },
    desc: 'Hardened iron blades hold a razor edge and outmatch brittle bronze arms in protracted melee.',
  },
  {
    id: 'wpn_steel_longsword',
    name: 'Tempered Steel Longsword',
    kind: 'weapon',
    track: 'melee_shock',
    tier: 4,
    eraId: 'medieval_feudal',
    techReq: 'blast_furnace',
    upgradesFrom: 'wpn_iron_gladius',
    appliesTo: ['clubman', 'champion'],
    stats: { attackBonus: 13, armorPiercingBonus: 4 },
    desc: 'High-carbon crucible steel swords slice through mail and resist snapping under heavy parries.',
  },

  // ── Polearms & Anti-Cavalry (Spearman / Pikeman) ──────────────────────────
  {
    id: 'wpn_wooden_spear',
    name: 'Fire-Hardened Tribal Spear',
    kind: 'weapon',
    track: 'polearm',
    tier: 1,
    eraId: 'stone_age',
    techReq: 'tribal_spears',
    upgradesFrom: null,
    appliesTo: ['spearman'],
    stats: { attackBonus: 0, rangeBonus: 0 },
    desc: 'Flint-tipped wooden spear giving early infantry reach against raiders and predators.',
  },
  {
    id: 'wpn_bronze_spear',
    name: 'Socketed Bronze Spear',
    kind: 'weapon',
    track: 'polearm',
    tier: 2,
    eraId: 'bronze_age',
    techReq: 'bronze_metallurgy',
    upgradesFrom: 'wpn_wooden_spear',
    appliesTo: ['spearman'],
    stats: { attackBonus: 3, armorPiercingBonus: 1 },
    desc: 'Cast bronze spearheads firmly socketed onto ash shafts sharpen infantry thrusts.',
  },
  {
    id: 'wpn_iron_sarissa',
    name: 'Iron Sarissa Phalanx Pike',
    kind: 'weapon',
    track: 'polearm',
    tier: 3,
    eraId: 'iron_classical',
    techReq: 'phalanx_pikes',
    upgradesFrom: 'wpn_bronze_spear',
    appliesTo: ['spearman', 'pikeman'],
    stats: { attackBonus: 7, rangeBonus: 0.35, armorPiercingBonus: 2 },
    desc: 'Counterweighted iron-tipped pikes create an impenetrable hedge against charging horsemen.',
  },
  {
    id: 'wpn_steel_halberd',
    name: 'Tempered Steel Halberd',
    kind: 'weapon',
    track: 'polearm',
    tier: 4,
    eraId: 'medieval_feudal',
    techReq: 'blast_furnace',
    upgradesFrom: 'wpn_iron_sarissa',
    appliesTo: ['spearman', 'pikeman'],
    stats: { attackBonus: 12, rangeBonus: 0.45, armorPiercingBonus: 5 },
    desc: 'Combined pike point, axe blade, and armor-hooking beak cleave plate-armored knights.',
  },

  // ── Cavalry & Chariot Arms ────────────────────────────────────────────────
  {
    id: 'wpn_chariot_lance',
    name: 'Bronze Chariot Javelin & Scythes',
    kind: 'weapon',
    track: 'cavalry_arms',
    tier: 1,
    eraId: 'bronze_age',
    techReq: 'wheel_and_chariotry',
    upgradesFrom: null,
    appliesTo: ['war_chariot'],
    stats: { attackBonus: 2 },
    desc: 'Bronze axle blades and javelin quivers turn spoked chariots into shock skirmishers.',
  },
  {
    id: 'wpn_desert_lance',
    name: 'Desert Iron Lance & Tusks',
    kind: 'weapon',
    track: 'cavalry_arms',
    tier: 2,
    eraId: 'iron_classical',
    techReq: 'desert_warfare',
    upgradesFrom: 'wpn_chariot_lance',
    appliesTo: ['camel_rider', 'war_elephant'],
    stats: { attackBonus: 5, armorPiercingBonus: 2 },
    desc: 'Long iron lances and metal-shod elephant tusks disrupt horse cavalry and heavy formations.',
  },
  {
    id: 'wpn_iron_cavalry_lance',
    name: 'Stirrup-Braced Cavalry Lance',
    kind: 'weapon',
    track: 'cavalry_arms',
    tier: 3,
    eraId: 'medieval_feudal',
    techReq: 'heavy_plow_stirrup',
    upgradesFrom: 'wpn_desert_lance',
    appliesTo: ['cavalry', 'knight', 'hussar'],
    stats: { attackBonus: 8, armorPiercingBonus: 3 },
    desc: 'Deep saddle cantles and iron lances channel horse momentum directly into the charge.',
  },
  {
    id: 'wpn_couched_steel_lance',
    name: 'Couched Steel Tourney Lance',
    kind: 'weapon',
    track: 'cavalry_arms',
    tier: 4,
    eraId: 'medieval_feudal',
    techReq: 'heavy_cavalry_chivalry',
    upgradesFrom: 'wpn_iron_cavalry_lance',
    appliesTo: ['cavalry', 'knight', 'hussar', 'paladin'],
    stats: { attackBonus: 14, armorPiercingBonus: 6 },
    desc: 'Vamplate-guarded steel lances shatter shield walls on decisive heavy cavalry impacts.',
  },

  // ── Firearms (Medieval Handgonne -> Railgun) ──────────────────────────────
  {
    id: 'wpn_handgonne',
    name: 'Smoothbore Black-Powder Handgonne',
    kind: 'weapon',
    track: 'firearms',
    tier: 1,
    eraId: 'medieval_feudal',
    techReq: 'black_powder_handgonnes',
    upgradesFrom: null,
    appliesTo: ['hand_cannoneer'],
    stats: { attackBonus: 2, rangeBonus: 0, armorPiercingBonus: 4 },
    desc: 'Short-range iron hand cannon — slow and inaccurate, yet punches straight through medieval plate.',
  },
  {
    id: 'wpn_flintlock_musket',
    name: 'Flintlock Smoothbore Musket',
    kind: 'weapon',
    track: 'firearms',
    tier: 2,
    eraId: 'gunpowder_maritime',
    techReq: 'flintlock_muskets',
    upgradesFrom: 'wpn_handgonne',
    appliesTo: ['hand_cannoneer', 'musketeer', 'grenadier'],
    stats: { attackBonus: 6, rangeBonus: 0.7, armorPiercingBonus: 5 },
    desc: 'Spark-ignited flintlock mechanisms enable crisp, weather-resistant line-infantry volleys.',
  },
  {
    id: 'wpn_dragoon_carbine',
    name: 'Flintlock Saddle Carbine',
    kind: 'weapon',
    track: 'firearms',
    tier: 2,
    eraId: 'gunpowder_maritime',
    techReq: 'dragoon_tactics',
    upgradesFrom: 'wpn_handgonne',
    appliesTo: ['dragoon'],
    stats: { attackBonus: 5, rangeBonus: 0.4, armorPiercingBonus: 4 },
    desc: 'Shortened flintlock carbine designed for firing and reloading rapidly from horseback.',
  },
  {
    id: 'wpn_rifled_minie',
    name: 'Rifled Minié-Ball Musket',
    kind: 'weapon',
    track: 'firearms',
    tier: 3,
    eraId: 'industrial_steam',
    techReq: 'rifled_barrels',
    upgradesFrom: 'wpn_flintlock_musket',
    appliesTo: ['musketeer', 'rifleman', 'grenadier'],
    stats: { attackBonus: 11, rangeBonus: 1.4, armorPiercingBonus: 6 },
    desc: 'Spin-stabilized conical lead projectiles triple effective infantry range and accuracy.',
  },
  {
    id: 'wpn_repeating_carbine',
    name: 'Lever-Action Repeating Carbine',
    kind: 'weapon',
    track: 'firearms',
    tier: 3,
    eraId: 'industrial_steam',
    techReq: 'repeating_carbines',
    upgradesFrom: 'wpn_dragoon_carbine',
    appliesTo: ['dragoon', 'mounted_rifleman'],
    stats: { attackBonus: 10, rangeBonus: 1.0, cooldownMult: 0.85 },
    desc: 'Tubular-magazine brass cartridges unleash sustained rapid-fire volleys on the move.',
  },
  {
    id: 'wpn_telescopic_rifle',
    name: 'Telescopic Precision Rifle',
    kind: 'weapon',
    track: 'firearms',
    tier: 4,
    eraId: 'modern_information',
    techReq: 'precision_optics',
    upgradesFrom: 'wpn_rifled_minie',
    appliesTo: ['sniper', 'rifleman'],
    stats: { attackBonus: 16, rangeBonus: 2.2, armorPiercingBonus: 8 },
    desc: 'Crosshair-etched glass optics enable surgical long-range elimination of high-value targets.',
  },
  {
    id: 'wpn_automatic_rifle',
    name: 'Recoil-Operated Automatic Firearm',
    kind: 'weapon',
    track: 'firearms',
    tier: 4,
    eraId: 'modern_information',
    techReq: 'automatic_firearms',
    upgradesFrom: 'wpn_rifled_minie',
    appliesTo: ['rifleman', 'machine_gunner', 'mechanized_infantry', 'commando'],
    stats: { attackBonus: 15, rangeBonus: 1.5, cooldownMult: 0.78 },
    desc: 'Belt- and magazine-fed automatic weapons sustain suppressive hailstorms of bullets.',
  },
  {
    id: 'wpn_shaped_charge_rocket',
    name: 'Shaped-Charge Anti-Armor Rocket',
    kind: 'weapon',
    track: 'firearms',
    tier: 4,
    eraId: 'modern_information',
    techReq: 'anti_armor_rockets',
    upgradesFrom: 'wpn_rifled_minie',
    appliesTo: ['anti_tank_squad'],
    stats: { attackBonus: 20, armorPiercingBonus: 14 },
    desc: 'Copper-lined HEAT warheads focus molten jets capable of defeating thick tank hulls.',
  },
  {
    id: 'wpn_pressurized_flamethrower',
    name: 'Pressurized Napalm Flamethrower',
    kind: 'weapon',
    track: 'firearms',
    tier: 4,
    eraId: 'modern_information',
    techReq: 'incendiary_warfare',
    upgradesFrom: 'wpn_flintlock_musket',
    appliesTo: ['flamethrower', 'commando'],
    stats: { attackBonus: 18, armorPiercingBonus: 6 },
    desc: 'Gel-fuel projectors flush entrenched bunkers and shatter fortified garrison positions.',
  },
  {
    id: 'wpn_em_rail_rifle',
    name: 'Electromagnetic Rail Rifle',
    kind: 'weapon',
    track: 'firearms',
    tier: 5,
    eraId: 'ai_singularity',
    techReq: 'railgun_ballistics',
    upgradesFrom: 'wpn_telescopic_rifle',
    appliesTo: ['rail_sniper', 'sniper', 'mechanized_infantry'],
    stats: { attackBonus: 28, rangeBonus: 3.0, armorPiercingBonus: 18 },
    desc: 'Lorentz-accelerated tungsten flechettes pierce composite armor across the battlefield.',
  },

  // ── Siege, Artillery & Armor Ordnance ─────────────────────────────────────
  {
    id: 'wpn_counterweight_sling',
    name: 'Iron-Shod Ram & Counterweight Sling',
    kind: 'weapon',
    track: 'siege_ordnance',
    tier: 1,
    eraId: 'medieval_feudal',
    techReq: 'siege_engineering',
    upgradesFrom: null,
    appliesTo: ['battering_ram', 'mangonel', 'trebuchet'],
    stats: { attackBonus: 6, rangeBonus: 0.5 },
    desc: 'Precision-balanced timber beams and iron ram heads crack stone walls and gatehouses.',
  },
  {
    id: 'wpn_bronze_bombard',
    name: 'Cast Bronze Bombard & Field Cannon',
    kind: 'weapon',
    track: 'siege_ordnance',
    tier: 2,
    eraId: 'gunpowder_maritime',
    techReq: 'siege_artillery_powder',
    upgradesFrom: 'wpn_counterweight_sling',
    appliesTo: ['field_cannon', 'bombard_cannon'],
    stats: { attackBonus: 12, rangeBonus: 0.8, armorPiercingBonus: 6 },
    desc: 'Heavy cast barrels hurl iron cannonballs that reduce medieval castles to rubble.',
  },
  {
    id: 'wpn_rifled_breech_howitzer',
    name: 'Rifled Steel Breech Cannon',
    kind: 'weapon',
    track: 'siege_ordnance',
    tier: 3,
    eraId: 'industrial_steam',
    techReq: 'rifled_artillery',
    upgradesFrom: 'wpn_bronze_bombard',
    appliesTo: ['field_cannon', 'bombard_cannon', 'artillery'],
    stats: { attackBonus: 20, rangeBonus: 1.5, armorPiercingBonus: 10 },
    desc: 'Bessemer-steel rifled barrels load rapidly from the breech with devastating high-explosive shells.',
  },
  {
    id: 'wpn_tank_cannon',
    name: 'Stabilized 105mm Tank Cannon',
    kind: 'weapon',
    track: 'siege_ordnance',
    tier: 4,
    eraId: 'modern_information',
    techReq: 'armored_warfare',
    upgradesFrom: 'wpn_rifled_breech_howitzer',
    appliesTo: ['armored_car', 'battle_tank'],
    stats: { attackBonus: 26, rangeBonus: 1.2, armorPiercingBonus: 14 },
    desc: 'Turret-mounted high-velocity armor-piercing cannon engineered for mobile armored breakthroughs.',
  },
  {
    id: 'wpn_radar_flak_gun',
    name: 'Radar-Guided Flak Autocannon',
    kind: 'weapon',
    track: 'siege_ordnance',
    tier: 4,
    eraId: 'modern_information',
    techReq: 'flak_air_defense',
    upgradesFrom: 'wpn_rifled_breech_howitzer',
    appliesTo: ['aa_gun'],
    stats: { attackBonus: 18, rangeBonus: 1.8 },
    desc: 'Proximity-fuzed high-velocity shells track and shred hostile aircraft and missiles.',
  },
  {
    id: 'wpn_singularity_plasma_lance',
    name: 'Singularity Plasma Lance',
    kind: 'weapon',
    track: 'siege_ordnance',
    tier: 5,
    eraId: 'ai_singularity',
    techReq: 'singularity_core',
    upgradesFrom: 'wpn_tank_cannon',
    appliesTo: ['singularity_mech', 'hover_cavalry'],
    stats: { attackBonus: 42, rangeBonus: 2.5, armorPiercingBonus: 24 },
    desc: 'Directed magnetic-confinement beams vaporize heavy armor and fortifications on contact.',
  },

  // ── Naval & Aviation Ordnance ─────────────────────────────────────────────
  {
    id: 'wpn_bronze_ram',
    name: 'Bronze Prow Ram & Deck Bows',
    kind: 'weapon',
    track: 'naval_ordnance',
    tier: 1,
    eraId: 'bronze_age',
    techReq: 'sailing_shipwrighting',
    upgradesFrom: null,
    appliesTo: ['galley'],
    stats: { attackBonus: 2 },
    desc: 'Heavy cast-bronze waterline ram paired with coastal marine archers.',
  },
  {
    id: 'wpn_greek_fire_siphon',
    name: 'Pressurized Greek Fire Siphon',
    kind: 'weapon',
    track: 'naval_ordnance',
    tier: 2,
    eraId: 'medieval_feudal',
    techReq: 'greek_fire_naval',
    upgradesFrom: 'wpn_bronze_ram',
    appliesTo: ['fire_ship', 'galley'],
    stats: { attackBonus: 10, armorPiercingBonus: 4 },
    desc: 'Bronze nozzle pumps project water-resistant liquid fire across enemy wooden hulls.',
  },
  {
    id: 'wpn_naval_broadside',
    name: 'Oceanic Broadside Battery',
    kind: 'weapon',
    track: 'naval_ordnance',
    tier: 3,
    eraId: 'gunpowder_maritime',
    techReq: 'oceanic_navigation',
    upgradesFrom: 'wpn_greek_fire_siphon',
    appliesTo: ['cannon_galleon', 'frigate'],
    stats: { attackBonus: 18, rangeBonus: 1.5, armorPiercingBonus: 8 },
    desc: 'Multi-deck iron cannon broadsides shatter rival warships and coastal bastions.',
  },
  {
    id: 'wpn_jet_airframe_missiles',
    name: 'Supersonic Airframe & Air-to-Ground Pods',
    kind: 'weapon',
    track: 'air_ordnance',
    tier: 1,
    eraId: 'modern_information',
    techReq: 'commercial_aviation',
    upgradesFrom: null,
    appliesTo: ['fighter_jet', 'stealth_bomber'],
    stats: { attackBonus: 14, rangeBonus: 1.2 },
    desc: 'Lightweight aluminum airframes and turbine engines deliver high-speed aerial strike capability.',
  },
  {
    id: 'wpn_rotary_gunship_pods',
    name: 'Rotary Rocket & Chin Autocannon',
    kind: 'weapon',
    track: 'air_ordnance',
    tier: 2,
    eraId: 'modern_information',
    techReq: 'rotary_aviation',
    upgradesFrom: 'wpn_jet_airframe_missiles',
    appliesTo: ['attack_helicopter'],
    stats: { attackBonus: 18, armorPiercingBonus: 10 },
    desc: 'Hover-stabilized anti-armor rocket pods and 30mm chain guns hunt armored columns.',
  },
  {
    id: 'wpn_swarm_micro_lasers',
    name: 'Autonomous Swarm Targeting Array',
    kind: 'weapon',
    track: 'air_ordnance',
    tier: 3,
    eraId: 'ai_singularity',
    techReq: 'orbital_drone_swarms',
    upgradesFrom: 'wpn_rotary_gunship_pods',
    appliesTo: ['autonomous_drone', 'fighter_jet'],
    stats: { attackBonus: 26, rangeBonus: 2.0, armorPiercingBonus: 14 },
    desc: 'Synchronized neural targeting coordinates hundreds of autonomous strike micro-drones.',
  },

  // ── Armor Tiers (Infantry, Cavalry, Vehicles) ─────────────────────────────
  {
    id: 'arm_woven_hide',
    name: 'Woven Reed Shield & Hide Tunic',
    kind: 'armor',
    track: 'armor_infantry',
    tier: 1,
    eraId: 'stone_age',
    techReq: 'woven_baskets',
    upgradesFrom: null,
    appliesTo: ['clubman', 'spearman', 'archer'],
    stats: { armorBonus: 1, hpBonus: 5 },
    desc: 'Lightweight woven bucklers and cured hides absorb glancing blows and wild animal bites.',
  },
  {
    id: 'arm_bronze_scale',
    name: 'Bronze Scale & Hoplite Shield',
    kind: 'armor',
    track: 'armor_infantry',
    tier: 2,
    eraId: 'bronze_age',
    techReq: 'bronze_metallurgy',
    upgradesFrom: 'arm_woven_hide',
    appliesTo: ['clubman', 'spearman', 'archer', 'skirmisher'],
    stats: { armorBonus: 2, hpBonus: 12 },
    desc: 'Overlapping bronze scales and rimmed wooden shields deflect early arrows and spear thrusts.',
  },
  {
    id: 'arm_iron_mail',
    name: 'Riveted Iron Chainmail',
    kind: 'armor',
    track: 'armor_infantry',
    tier: 3,
    eraId: 'iron_classical',
    techReq: 'iron_smelting',
    upgradesFrom: 'arm_bronze_scale',
    appliesTo: ['clubman', 'spearman', 'pikeman', 'archer', 'skirmisher', 'champion'],
    stats: { armorBonus: 4, hpBonus: 22 },
    desc: 'Interlocking iron rings protect infantry torsos while preserving battlefield agility.',
  },
  {
    id: 'arm_steel_plate',
    name: 'Articulated Steel Plate Armor',
    kind: 'armor',
    track: 'armor_infantry',
    tier: 4,
    eraId: 'medieval_feudal',
    techReq: 'blast_furnace',
    upgradesFrom: 'arm_iron_mail',
    appliesTo: ['champion', 'pikeman', 'crossbowman'],
    stats: { armorBonus: 7, hpBonus: 36 },
    desc: 'Sloped cast-and-tempered steel plates turn aside swords, lances, and standard arrows.',
  },
  {
    id: 'arm_horse_barding',
    name: 'Iron & Steel Horse Barding',
    kind: 'armor',
    track: 'armor_cavalry',
    tier: 2,
    eraId: 'medieval_feudal',
    techReq: 'stirrups_barding',
    upgradesFrom: 'arm_bronze_scale',
    appliesTo: ['cavalry', 'knight', 'paladin', 'hussar'],
    stats: { armorBonus: 5, hpBonus: 30 },
    desc: 'Armored chanfron and crinet barding shield warhorses from volley fire during frontal charges.',
  },
  {
    id: 'arm_rolled_steel_hull',
    name: 'Rolled Bessemer Steel Plating',
    kind: 'armor',
    track: 'armor_vehicle',
    tier: 1,
    eraId: 'industrial_steam',
    techReq: 'bessemer_steel',
    upgradesFrom: null,
    appliesTo: ['armored_car', 'battle_tank', 'battleship', 'aircraft_carrier', 'frigate'],
    stats: { armorBonus: 6, hpBonus: 45 },
    desc: 'Mass-produced rolled steel plates harden dreadnought hulls and early armored vehicles.',
  },
  {
    id: 'arm_chobham_composite',
    name: 'Chobham Ceramic-Carbon Composite Armor',
    kind: 'armor',
    track: 'armor_vehicle',
    tier: 2,
    eraId: 'modern_information',
    techReq: 'composite_armor',
    upgradesFrom: 'arm_rolled_steel_hull',
    appliesTo: ['battle_tank', 'mechanized_infantry', 'armored_car', 'battleship', 'aircraft_carrier'],
    stats: { armorBonus: 12, hpBonus: 95 },
    desc: 'Layered ceramic tiles and carbon-fiber matrices defeat both kinetic penetrators and HEAT rockets.',
  },
  {
    id: 'arm_superconductor_lattice',
    name: 'Superconducting Reactive Lattice',
    kind: 'armor',
    track: 'armor_vehicle',
    tier: 3,
    eraId: 'ai_singularity',
    techReq: 'metamaterials_superconductors',
    upgradesFrom: 'arm_chobham_composite',
    appliesTo: ['battle_tank', 'mechanized_infantry', 'hover_cavalry', 'singularity_mech', 'rail_sniper'],
    stats: { armorBonus: 20, hpBonus: 160 },
    desc: 'Electromagnetic metamaterial armor dissipates railgun kinetic shocks and thermal beams.',
  },
]);

export const CIV_WEAPON_BY_ID = Object.freeze(
  Object.fromEntries(CIV_WEAPONS.map((w) => [w.id, w])),
);

export function getWeaponsForUnit(unitId) {
  return CIV_WEAPONS.filter((w) => w.appliesTo.includes(unitId));
}

/** Baseline bare-hands stats when a trained campaign soldier has not yet picked up a manufactured weapon. */
export const UNARMED_ATTACK = 3;
export const UNARMED_RANGE = 0.68;

/**
 * Resolve live combat & survival stats for a unit from its physically equipped gear
 * (`unit.equipment = { weapon, clothes, armor, tool }`).
 * Units without an `equipment` object (e.g. Skirmish/Battle-Lab/legacy saves) keep full base stats.
 */
export function resolveEquippedUnitStats(unit, baseDef) {
  const baseAttack = Number(baseDef?.attack) || 0;
  const baseRange = Number(baseDef?.range) || UNARMED_RANGE;
  const baseArmor = Number(baseDef?.armor) || 0;
  const baseAp = baseDef?.armorPiercing === true;
  if (!unit || !unit.equipment) {
    return {
      usesEquipment: false,
      armed: baseAttack > 0,
      weapon: null,
      clothes: null,
      armorItem: null,
      tool: null,
      basket: null,
      attack: baseAttack,
      range: baseRange,
      armor: baseArmor,
      armorPiercing: baseAp,
      hpBonus: 0,
      speedBonus: 0,
      gatherMult: 1,
      carryCapBonus: 0,
    };
  }
  const eq = unit.equipment;
  const weapon = eq.weapon ? CIV_WEAPON_BY_ID[eq.weapon] || null : null;
  const clothes = eq.clothes ? CIV_WEAPON_BY_ID[eq.clothes] || null : null;
  const armorItem = eq.armor ? CIV_WEAPON_BY_ID[eq.armor] || null : null;
  const tool = eq.tool ? CIV_WEAPON_BY_ID[eq.tool] || null : null;
  const basket = eq.basket ? CIV_WEAPON_BY_ID[eq.basket] || null : null;

  const isCombatRole = baseDef?.role && baseDef.role !== 'civilian';
  const armed = !isCombatRole || Boolean(weapon);
  const attack = isCombatRole && !weapon
    ? UNARMED_ATTACK
    : baseAttack + (Number(weapon?.stats?.attackBonus) || 0);
  const range = isCombatRole && !weapon
    ? UNARMED_RANGE
    : baseRange + (Number(weapon?.stats?.rangeBonus) || 0);
  const armor = (isCombatRole && !armorItem && !clothes ? 0 : baseArmor)
    + (Number(clothes?.stats?.armorBonus) || 0)
    + (Number(armorItem?.stats?.armorBonus) || 0);
  const armorPiercing = armed && (baseAp || (Number(weapon?.stats?.armorPiercingBonus) || 0) >= 5);
  const hpBonus = (Number(clothes?.stats?.hpBonus) || 0) + (Number(armorItem?.stats?.hpBonus) || 0);
  const speedBonus = Number(clothes?.stats?.speedBonus) || 0;
  const gatherMult = 1 + (Number(tool?.stats?.gatherMultBonus) || 0) + (Number(basket?.stats?.gatherMultBonus) || 0);
  const carryCapBonus = Number(basket?.stats?.carryCapBonus) || 0;

  return {
    usesEquipment: true,
    armed,
    weapon,
    clothes,
    armorItem,
    tool,
    basket,
    attack,
    range,
    armor,
    armorPiercing,
    hpBonus,
    speedBonus,
    gatherMult,
    carryCapBonus,
  };
}

/** Return compatible gear items of a given kind for a unit typeId, ordered highest tier first. */
export function getCompatibleGearForUnit(unitTypeId, kind) {
  return CIV_WEAPONS
    .filter((item) => item.kind === kind && item.appliesTo.includes(unitTypeId))
    .sort((a, b) => (b.tier - a.tier));
}
