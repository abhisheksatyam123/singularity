/**
 * Civilization RTS Eras, Resources & Technology Tree Configuration.
 *
 * Pure static config (ZERO DOM, ZERO simulation imports, named exports only).
 * Defines 8 core resources, 8 progressive eras from Stone Age (8000 BCE) to
 * AI & Singularity Age (2030 CE), and real-world industrial, economic, transit,
 * military, firearms, mounted-warfare, and scientific technologies spanning all 8 eras.
 */

import { CANONICAL_ERAS, normalizeEraId, eraIndexForId } from '../progression/eraTable.js';

/**
 * Core resource definitions used across gathering, construction, unit training,
 * era advancement, and technology research.
 * @type {ReadonlyArray<{
 *   id: string,
 *   name: string,
 *   icon: string,
 *   color: string,
 *   eraId: string
 * }>}
 */
export const CIV_RESOURCES = Object.freeze([
  Object.freeze({
    id: 'wood',
    name: 'Wood',
    icon: '🪵',
    color: '#8b5a2b',
    eraId: 'stone_age',
  }),
  Object.freeze({
    id: 'food',
    name: 'Food',
    icon: '🌾',
    color: '#6bbf59',
    eraId: 'stone_age',
  }),
  Object.freeze({
    id: 'stone',
    name: 'Stone',
    icon: '🪨',
    color: '#9aa0a6',
    eraId: 'stone_age',
  }),
  Object.freeze({
    id: 'gold',
    name: 'Gold',
    icon: '🪙',
    color: '#e5b83b',
    eraId: 'bronze_age',
  }),
  Object.freeze({
    id: 'iron',
    name: 'Iron',
    icon: '⛓️',
    color: '#708090',
    eraId: 'iron_classical',
  }),
  Object.freeze({
    id: 'oil',
    name: 'Oil',
    icon: '🛢️',
    color: '#2c2f33',
    eraId: 'modern_information',
  }),
  Object.freeze({
    id: 'science',
    name: 'Science',
    icon: '🔬',
    color: '#4ea8de',
    eraId: 'stone_age',
  }),
  Object.freeze({
    id: 'compute',
    name: 'Compute',
    icon: '🧠',
    color: '#a855f7',
    eraId: 'modern_information',
  }),
]);

/**
 * Lookup map of resource definitions keyed by resource id.
 * @type {Readonly<Record<string, (typeof CIV_RESOURCES)[number]>>}
 */
export const CIV_RESOURCE_BY_ID = Object.freeze(
  Object.fromEntries(CIV_RESOURCES.map((res) => [res.id, res]))
);

/**
 * Eight progressive historical and futuristic eras from Stone Age to Singularity.
 * @type {ReadonlyArray<{
 *   id: string,
 *   index: number,
 *   name: string,
 *   startYear: number,
 *   advanceCost: Readonly<Record<string, number>>,
 *   requiredTechs: number,
 *   popCapBonus: number,
 *   borderBonus: number,
 *   desc: string
 * }>}
 */
export const CIV_ERAS = Object.freeze([
  Object.freeze({
    id: 'stone_age',
    index: 0,
    name: 'Stone Age',
    startYear: -8000,
    advanceCost: Object.freeze({}),
    requiredTechs: 0,
    popCapBonus: 15,
    borderBonus: 0,
    desc: 'Foraging bands establish permanent hearths, shape flint tools, and clear early timber settlements.',
  }),
  Object.freeze({
    id: 'bronze_age',
    index: 1,
    name: 'Bronze Age',
    startYear: -3000,
    advanceCost: Object.freeze({ food: 250, wood: 200, stone: 100 }),
    requiredTechs: 3,
    popCapBonus: 20,
    borderBonus: 2,
    desc: 'Copper-tin smelting, wheeled transport, and irrigated river valleys give rise to walled city-states.',
  }),
  Object.freeze({
    id: 'iron_classical',
    index: 2,
    name: 'Iron & Classical Age',
    startYear: -1200,
    advanceCost: Object.freeze({ food: 450, wood: 350, stone: 250, gold: 150 }),
    requiredTechs: 3,
    popCapBonus: 25,
    borderBonus: 3,
    desc: 'Iron metallurgy, paved stone highways, coinage, and aqueducts connect sprawling classical empires.',
  }),
  Object.freeze({
    id: 'medieval_feudal',
    index: 3,
    name: 'Medieval Age',
    startYear: 500,
    advanceCost: Object.freeze({ food: 700, wood: 500, stone: 450, gold: 300, iron: 200 }),
    requiredTechs: 3,
    popCapBonus: 30,
    borderBonus: 4,
    desc: 'Three-field agriculture, water-powered mills, stirrup cavalry, and early black powder reshape society.',
  }),
  Object.freeze({
    id: 'gunpowder_maritime',
    index: 4,
    name: 'Gunpowder & Maritime Age',
    startYear: 1500,
    advanceCost: Object.freeze({ food: 900, wood: 650, stone: 550, gold: 450, iron: 350 }),
    requiredTechs: 3,
    popCapBonus: 38,
    borderBonus: 5,
    desc: 'Muskets, siege artillery, star forts, and ocean-going galleons open the age of sail and gunpowder empires.',
  }),
  Object.freeze({
    id: 'industrial_steam',
    index: 5,
    name: 'Industrial & Steam Age',
    startYear: 1760,
    advanceCost: Object.freeze({ food: 1100, wood: 800, stone: 700, gold: 600, iron: 500 }),
    requiredTechs: 3,
    popCapBonus: 45,
    borderBonus: 6,
    desc: 'Steam engines, Bessemer steel, railroads, and telegraphs ignite mass industrial production and rapid transit.',
  }),
  Object.freeze({
    id: 'modern_information',
    index: 6,
    name: 'Modern & Information Age',
    startYear: 1920,
    advanceCost: Object.freeze({ food: 1600, stone: 1000, gold: 1100, iron: 900, oil: 500 }),
    requiredTechs: 4,
    popCapBonus: 70,
    borderBonus: 7,
    desc: 'Internal combustion, power grids, aviation, semiconductors, and global networks automate commerce and precision warfare.',
  }),
  Object.freeze({
    id: 'ai_singularity',
    index: 7,
    name: 'AI & Singularity Age',
    startYear: 2030,
    advanceCost: Object.freeze({ gold: 3500, oil: 1600, science: 1800, compute: 1200 }),
    requiredTechs: 8,
    popCapBonus: 120,
    borderBonus: 12,
    desc: 'Frontier neural networks, autonomous robotics fabs, fusion power, and self-improving AGI transform civilization.',
  }),
]);

/**
 * Lookup map of era definitions keyed by era id.
 * @type {Readonly<Record<string, (typeof CIV_ERAS)[number]>>}
 */
export const CIV_ERA_BY_ID = Object.freeze(
  Object.fromEntries(CIV_ERAS.map((era) => [era.id, era]))
);

/**
 * Real-world industrial, economic, transit, military, firearms, mounted-warfare,
 * and scientific technologies distributed across all 8 eras.
 * @type {ReadonlyArray<{
 *   id: string,
 *   eraId: string,
 *   name: string,
 *   category: 'industry'|'economy'|'transit'|'military'|'science'|'civic',
 *   cost: Readonly<Record<string, number>>,
 *   researchTicks: number,
 *   prereqs: ReadonlyArray<string>,
 *   effects: Readonly<{
 *     gatherSpeedMult?: number,
 *     buildSpeedMult?: number,
 *     moveSpeedMult?: number,
 *     transitCapMult?: number,
 *     attackMult?: number,
 *     armorBonus?: number,
 *     popCapBonus?: number,
 *     scienceRateMult?: number,
 *     unlockUnits?: ReadonlyArray<string>,
 *     unlockBuildings?: ReadonlyArray<string>,
 *     unlockTransitTier?: string
 *   }>,
 *   desc: string
 * }>}
 */
export const CIV_TECHS = Object.freeze([
  // ── Era 0: Stone Age ───────────────────────────────────────────────────────
  Object.freeze({
    id: 'flint_tools',
    eraId: 'stone_age',
    name: 'Flint Tools',
    category: 'industry',
    cost: Object.freeze({ science: 25, stone: 20 }),
    researchTicks: 180,
    prereqs: Object.freeze([]),
    effects: Object.freeze({ gatherSpeedMult: 1.12, buildSpeedMult: 1.08 }),
    desc: 'Knapped flint blades and scrapers speed up early resource harvesting and shelter framing.',
  }),
  Object.freeze({
    id: 'fire_hearths',
    eraId: 'stone_age',
    name: 'Fire Hearths',
    category: 'economy',
    cost: Object.freeze({ science: 30, wood: 30 }),
    researchTicks: 200,
    prereqs: Object.freeze([]),
    effects: Object.freeze({ popCapBonus: 5, gatherSpeedMult: 1.08 }),
    desc: 'Controlled cooking hearths unlock greater nutrition from wild harvests and support larger camps.',
  }),
  Object.freeze({
    id: 'woven_baskets',
    eraId: 'stone_age',
    name: 'Woven Baskets',
    category: 'transit',
    cost: Object.freeze({ science: 35, wood: 35, food: 20 }),
    researchTicks: 210,
    prereqs: Object.freeze(['flint_tools']),
    effects: Object.freeze({
      transitCapMult: 1.15,
      unlockBuildings: Object.freeze(['granary']),
      unlockTransitTier: 'porter_paths',
    }),
    desc: 'Woven reed baskets let villagers haul larger loads and store surplus grain in granaries.',
  }),
  Object.freeze({
    id: 'stone_axes',
    eraId: 'stone_age',
    name: 'Stone Axes',
    category: 'industry',
    cost: Object.freeze({ science: 40, wood: 30, stone: 35 }),
    researchTicks: 220,
    prereqs: Object.freeze(['flint_tools']),
    effects: Object.freeze({ gatherSpeedMult: 1.15, buildSpeedMult: 1.12 }),
    desc: 'Hafted ground-stone axes accelerate timber felling and heavy woodworking.',
  }),
  Object.freeze({
    id: 'tribal_spears',
    eraId: 'stone_age',
    name: 'Tribal Spears',
    category: 'military',
    cost: Object.freeze({ science: 45, wood: 40, stone: 25 }),
    researchTicks: 220,
    prereqs: Object.freeze(['flint_tools']),
    effects: Object.freeze({
      attackMult: 1.1,
      unlockUnits: Object.freeze(['spearman']),
    }),
    desc: 'Fire-hardened wooden shafts tipped with flint points enable organized spear formations.',
  }),

  // ── Era 1: Bronze Age ──────────────────────────────────────────────────────
  Object.freeze({
    id: 'pottery_kilns',
    eraId: 'bronze_age',
    name: 'Pottery Kilns',
    category: 'economy',
    cost: Object.freeze({ science: 80, wood: 60, stone: 50 }),
    researchTicks: 280,
    prereqs: Object.freeze(['fire_hearths', 'woven_baskets']),
    effects: Object.freeze({
      scienceRateMult: 1.12,
      popCapBonus: 8,
      unlockUnits: Object.freeze(['scholar']),
      unlockBuildings: Object.freeze(['timber_house', 'research_hall']),
    }),
    desc: 'High-heat clay kilns preserve grain and oil while fostering record-keeping tablets and scholarship.',
  }),
  Object.freeze({
    id: 'bronze_metallurgy',
    eraId: 'bronze_age',
    name: 'Bronze Metallurgy',
    category: 'industry',
    cost: Object.freeze({ science: 95, stone: 70, gold: 40 }),
    researchTicks: 310,
    prereqs: Object.freeze(['stone_axes', 'pottery_kilns']),
    effects: Object.freeze({
      gatherSpeedMult: 1.16,
      attackMult: 1.12,
      armorBonus: 1,
      unlockBuildings: Object.freeze(['quarry_camp']),
    }),
    desc: 'Alloying copper with tin yields durable bronze chisels, picks, shields, and spearheads.',
  }),
  Object.freeze({
    id: 'wheel_and_chariotry',
    eraId: 'bronze_age',
    name: 'Wheel & Chariotry',
    category: 'transit',
    cost: Object.freeze({ science: 110, wood: 90, gold: 45 }),
    researchTicks: 330,
    prereqs: Object.freeze(['stone_axes', 'woven_baskets']),
    effects: Object.freeze({
      moveSpeedMult: 1.12,
      transitCapMult: 1.2,
      unlockUnits: Object.freeze(['war_chariot', 'bullock_cart']),
      unlockBuildings: Object.freeze(['chariot_stable']),
      unlockTransitTier: 'ox_carts',
    }),
    desc: 'Spoked wheels and draft harnesses revolutionize bulk overland freight and mobile chariot warfare.',
  }),
  Object.freeze({
    id: 'equestrian_archery',
    eraId: 'iron_classical',
    name: 'Equestrian Archery',
    category: 'military',
    cost: Object.freeze({ science: 165, wood: 110, food: 95, gold: 55 }),
    researchTicks: 340,
    prereqs: Object.freeze(['archery_fletching', 'wheel_and_chariotry']),
    effects: Object.freeze({
      moveSpeedMult: 1.08,
      attackMult: 1.08,
      unlockUnits: Object.freeze(['horse_archer']),
    }),
    desc: 'Mounted steppe horsemen loose recurve arrows at full gallop, dominating open-field skirmishes.',
  }),
  Object.freeze({
    id: 'irrigation_canals',
    eraId: 'bronze_age',
    name: 'Irrigation Canals',
    category: 'economy',
    cost: Object.freeze({ science: 100, wood: 70, stone: 80 }),
    researchTicks: 320,
    prereqs: Object.freeze(['woven_baskets']),
    effects: Object.freeze({ gatherSpeedMult: 1.18, popCapBonus: 10 }),
    desc: 'Engineered river channels bring reliable water to arid fields, multiplying harvests.',
  }),
  Object.freeze({
    id: 'masonry_walls',
    eraId: 'bronze_age',
    name: 'Masonry Walls',
    category: 'military',
    cost: Object.freeze({ science: 105, stone: 120, wood: 50 }),
    researchTicks: 320,
    prereqs: Object.freeze(['stone_axes']),
    effects: Object.freeze({
      buildSpeedMult: 1.15,
      armorBonus: 1,
      unlockBuildings: Object.freeze(['watchtower', 'castle']),
    }),
    desc: 'Dressed stone blocks and mortar fortify watchtowers and civic perimeters against raids.',
  }),

  // ── Era 2: Iron & Classical Age ────────────────────────────────────────────
  Object.freeze({
    id: 'iron_smelting',
    eraId: 'iron_classical',
    name: 'Iron Smelting',
    category: 'industry',
    cost: Object.freeze({ science: 180, stone: 110, iron: 60 }),
    researchTicks: 400,
    prereqs: Object.freeze(['bronze_metallurgy']),
    effects: Object.freeze({
      gatherSpeedMult: 1.18,
      attackMult: 1.15,
      armorBonus: 2,
      unlockUnits: Object.freeze(['iron_smith']),
      unlockBuildings: Object.freeze(['siege_workshop']),
    }),
    desc: 'Bloomery furnaces forge abundant iron tools and armaments stronger than bronze.',
  }),
  Object.freeze({
    id: 'paved_stone_roads',
    eraId: 'iron_classical',
    name: 'Paved Stone Roads',
    category: 'transit',
    cost: Object.freeze({ science: 190, stone: 180, gold: 80 }),
    researchTicks: 420,
    prereqs: Object.freeze(['wheel_and_chariotry', 'masonry_walls']),
    effects: Object.freeze({
      moveSpeedMult: 1.18,
      transitCapMult: 1.22,
      unlockTransitTier: 'paved_highways',
    }),
    desc: 'Graded, drained stone highways allow wagons, couriers, and legions to march in all seasons.',
  }),
  Object.freeze({
    id: 'archery_fletching',
    eraId: 'bronze_age',
    name: 'Archery & Fletching',
    category: 'military',
    cost: Object.freeze({ science: 95, wood: 75, food: 40 }),
    researchTicks: 390,
    prereqs: Object.freeze(['tribal_spears', 'woven_baskets']),
    effects: Object.freeze({
      attackMult: 1.12,
      unlockUnits: Object.freeze(['archer']),
      unlockBuildings: Object.freeze(['archery_range']),
    }),
    desc: 'Early self bows and fletched arrows equip foot archers; later ages upgrade their bows and drills.',
  }),
  Object.freeze({
    id: 'stirrups_barding',
    eraId: 'medieval_feudal',
    name: 'Stirrups & Horse Barding',
    category: 'military',
    cost: Object.freeze({ science: 220, iron: 120, gold: 95 }),
    researchTicks: 440,
    prereqs: Object.freeze(['heavy_plow_stirrup', 'iron_smelting']),
    effects: Object.freeze({
      armorBonus: 2,
      attackMult: 1.12,
      unlockUnits: Object.freeze(['knight']),
    }),
    desc: 'Paired metal stirrups and armored horse barding enable couched-lance heavy knight charges.',
  }),
  Object.freeze({
    id: 'coinage_markets',
    eraId: 'iron_classical',
    name: 'Coinage & Markets',
    category: 'economy',
    cost: Object.freeze({ science: 200, gold: 140, iron: 50 }),
    researchTicks: 420,
    prereqs: Object.freeze(['pottery_kilns', 'bronze_metallurgy']),
    effects: Object.freeze({ scienceRateMult: 1.14, transitCapMult: 1.15 }),
    desc: 'Standardized stamped coinage lubricates long-distance trade and public tax collection.',
  }),
  Object.freeze({
    id: 'aqueduct_engineering',
    eraId: 'iron_classical',
    name: 'Aqueduct Engineering',
    category: 'science',
    cost: Object.freeze({ science: 215, stone: 200, gold: 100 }),
    researchTicks: 440,
    prereqs: Object.freeze(['irrigation_canals', 'masonry_walls']),
    effects: Object.freeze({ popCapBonus: 18, buildSpeedMult: 1.15, scienceRateMult: 1.1 }),
    desc: 'Arched stone aqueducts deliver fresh mountain water to dense urban centers.',
  }),

  // ── Era 3: Medieval Age ────────────────────────────────────────────────────
  Object.freeze({
    id: 'crop_rotation',
    eraId: 'medieval_feudal',
    name: 'Three-Field Crop Rotation',
    category: 'economy',
    cost: Object.freeze({ science: 320, food: 220, wood: 140 }),
    researchTicks: 500,
    prereqs: Object.freeze(['irrigation_canals']),
    effects: Object.freeze({ gatherSpeedMult: 1.2, popCapBonus: 16 }),
    desc: 'Rotating legumes, winter grain, and fallow fields restores soil nitrogen and curbs famine.',
  }),
  Object.freeze({
    id: 'heavy_plow_stirrup',
    eraId: 'medieval_feudal',
    name: 'Heavy Plow & Stirrup',
    category: 'military',
    cost: Object.freeze({ science: 350, iron: 160, wood: 140, gold: 120 }),
    researchTicks: 520,
    prereqs: Object.freeze(['iron_smelting', 'wheel_and_chariotry']),
    effects: Object.freeze({
      moveSpeedMult: 1.12,
      attackMult: 1.15,
      unlockUnits: Object.freeze(['cavalry']),
    }),
    desc: 'Iron mouldboard plows turn heavy northern soils while stirrups anchor armored shock cavalry.',
  }),
  Object.freeze({
    id: 'watermills',
    eraId: 'medieval_feudal',
    name: 'Watermills & Camshafts',
    category: 'industry',
    cost: Object.freeze({ science: 360, wood: 220, stone: 180, iron: 120 }),
    researchTicks: 540,
    prereqs: Object.freeze(['iron_smelting', 'aqueduct_engineering']),
    effects: Object.freeze({ gatherSpeedMult: 1.16, buildSpeedMult: 1.18 }),
    desc: 'River-driven wheels mechanize grain milling, trip-hammers, and timber sawing.',
  }),
  Object.freeze({
    id: 'printing_press',
    eraId: 'medieval_feudal',
    name: 'Movable-Type Printing Press',
    category: 'science',
    cost: Object.freeze({ science: 400, wood: 180, iron: 140, gold: 180 }),
    researchTicks: 560,
    prereqs: Object.freeze(['coinage_markets', 'watermills']),
    effects: Object.freeze({ scienceRateMult: 1.28 }),
    desc: 'Mechanical movable type spreads engineering treatises and accelerates scientific literacy.',
  }),
  Object.freeze({
    id: 'black_powder',
    eraId: 'medieval_feudal',
    name: 'Black Powder Alchemy',
    category: 'military',
    cost: Object.freeze({ science: 420, iron: 180, gold: 200 }),
    researchTicks: 580,
    prereqs: Object.freeze(['iron_smelting', 'glassblowing_chemistry']),
    effects: Object.freeze({
      attackMult: 1.18,
      unlockUnits: Object.freeze([]),
      unlockBuildings: Object.freeze(['gunsmith_armory']),
    }),
    desc: 'Saltpeter, charcoal, and sulfur propellants pierce plate armor and usher in firearm infantry.',
  }),
  Object.freeze({
    id: 'black_powder_handgonnes',
    eraId: 'medieval_feudal',
    name: 'Black Powder Handgonnes',
    category: 'military',
    cost: Object.freeze({ science: 440, iron: 200, gold: 210 }),
    researchTicks: 590,
    prereqs: Object.freeze(['black_powder']),
    effects: Object.freeze({
      attackMult: 1.12,
      unlockUnits: Object.freeze(['hand_cannoneer']),
    }),
    desc: 'Cast-iron hand cannons deliver thunderous short-range volleys that shatter heavy medieval plate.',
  }),

  // ── Era 4/5: Gunpowder & Maritime (4) + Industrial & Steam (5) ──────────────────────────────────────────
  Object.freeze({
    id: 'steam_engine',
    eraId: 'industrial_steam',
    name: 'Watt Steam Engine',
    category: 'industry',
    cost: Object.freeze({ science: 600, iron: 320, wood: 240, gold: 280 }),
    researchTicks: 660,
    prereqs: Object.freeze(['coal_coke_smelting', 'blast_furnace', 'scientific_method']),
    effects: Object.freeze({ gatherSpeedMult: 1.22, buildSpeedMult: 1.2 }),
    desc: 'Separate-condenser steam engines decouple factory power from rivers and drive deep mining pumps.',
  }),
  Object.freeze({
    id: 'bessemer_steel',
    eraId: 'industrial_steam',
    name: 'Bessemer Steel Process',
    category: 'industry',
    cost: Object.freeze({ science: 660, iron: 420, stone: 240, gold: 300 }),
    researchTicks: 680,
    prereqs: Object.freeze(['coal_coke_smelting', 'steam_engine', 'industrial_chemistry']),
    effects: Object.freeze({
      buildSpeedMult: 1.22,
      armorBonus: 2,
      popCapBonus: 22,
      unlockBuildings: Object.freeze(['brick_apartment']),
    }),
    desc: 'Air-blasted converters mass-produce high-tensile structural steel for bridges, rails, and high-rises.',
  }),
  Object.freeze({
    id: 'railroad_networks',
    eraId: 'industrial_steam',
    name: 'Railroad Networks',
    category: 'transit',
    cost: Object.freeze({ science: 700, iron: 450, wood: 300, gold: 360 }),
    researchTicks: 700,
    prereqs: Object.freeze(['steam_engine', 'bessemer_steel', 'paved_stone_roads']),
    effects: Object.freeze({
      moveSpeedMult: 1.22,
      transitCapMult: 1.35,
      unlockTransitTier: 'steam_rail',
    }),
    desc: 'Steel trackways and steam locomotives haul bulk ore, grain, and passengers across continents.',
  }),
  Object.freeze({
    id: 'telegraph_comms',
    eraId: 'industrial_steam',
    name: 'Electric Telegraph',
    category: 'science',
    cost: Object.freeze({ science: 640, iron: 220, gold: 320 }),
    researchTicks: 650,
    prereqs: Object.freeze(['scientific_method', 'industrial_chemistry', 'railroad_networks']),
    effects: Object.freeze({ scienceRateMult: 1.22, transitCapMult: 1.15 }),
    desc: 'Wireline electrical signaling coordinates railway dispatch, commodity prices, and field commands.',
  }),
  Object.freeze({
    id: 'oceanic_navigation',
    eraId: 'gunpowder_maritime',
    name: 'Oceanic Navigation',
    category: 'transit',
    cost: Object.freeze({ food: 380, gold: 260, science: 210 }),
    researchTicks: 1700,
    prereqs: Object.freeze(['magnetic_compass', 'scientific_method']),
    effects: Object.freeze({ moveSpeedMult: 1.08, transitCapMult: 1.1 }),
    desc: 'Carracks, astrolabes, and printed charts carry trade across open oceans.',
  }),
  Object.freeze({
    id: 'star_fort_bastions',
    eraId: 'gunpowder_maritime',
    name: 'Star Forts & Bastions',
    category: 'military',
    cost: Object.freeze({ stone: 420, gold: 280, science: 220 }),
    researchTicks: 1750,
    prereqs: Object.freeze(['siege_engineering', 'black_powder']),
    effects: Object.freeze({ armorBonus: 2 }),
    desc: 'Angled bastion walls shrug off cannon fire.',
  }),
  Object.freeze({
    id: 'flintlock_muskets',
    eraId: 'gunpowder_maritime',
    name: 'Flintlock Muskets',
    category: 'military',
    cost: Object.freeze({ science: 630, iron: 310, wood: 180, gold: 290 }),
    researchTicks: 650,
    prereqs: Object.freeze(['black_powder_handgonnes']),
    effects: Object.freeze({
      attackMult: 1.14,
      unlockUnits: Object.freeze(['musketeer']),
      unlockBuildings: Object.freeze(['gunsmith_armory']),
    }),
    desc: 'Standardized flintlock ignition and paper cartridges double infantry volley cadence in all weather.',
  }),
  Object.freeze({
    id: 'dragoon_tactics',
    eraId: 'gunpowder_maritime',
    name: 'Dragoon Mounted Tactics',
    category: 'military',
    cost: Object.freeze({ science: 670, iron: 340, food: 240, gold: 320 }),
    researchTicks: 680,
    prereqs: Object.freeze(['flintlock_muskets', 'heavy_plow_stirrup']),
    effects: Object.freeze({
      moveSpeedMult: 1.1,
      attackMult: 1.1,
      unlockUnits: Object.freeze(['dragoon']),
    }),
    desc: 'Mounted musket troops combine cavalry maneuverability with disciplined carbine fire.',
  }),
  Object.freeze({
    id: 'rifled_barrels',
    eraId: 'industrial_steam',
    name: 'Rifled Barrels & Minié Ball',
    category: 'military',
    cost: Object.freeze({ science: 710, iron: 380, gold: 340 }),
    researchTicks: 700,
    prereqs: Object.freeze(['flintlock_muskets', 'bessemer_steel', 'machine_tools']),
    effects: Object.freeze({
      attackMult: 1.16,
      unlockUnits: Object.freeze(['rifleman']),
    }),
    desc: 'Spiral barrel grooves spin-stabilize conical bullets, tripling effective infantry firing range.',
  }),
  Object.freeze({
    id: 'repeating_carbines',
    eraId: 'industrial_steam',
    name: 'Lever-Action Repeating Carbines',
    category: 'military',
    cost: Object.freeze({ science: 750, iron: 410, gold: 380 }),
    researchTicks: 720,
    prereqs: Object.freeze(['rifled_barrels', 'dragoon_tactics']),
    effects: Object.freeze({
      attackMult: 1.12,
      moveSpeedMult: 1.08,
      unlockUnits: Object.freeze(['mounted_rifleman']),
    }),
    desc: 'Tubular-magazine repeaters let fast mounted scouts lay down rapid, sustained rifle fire.',
  }),
  Object.freeze({
    id: 'rifled_artillery',
    eraId: 'industrial_steam',
    name: 'Rifled Breech Artillery',
    category: 'military',
    cost: Object.freeze({ science: 720, iron: 400, gold: 350 }),
    researchTicks: 700,
    prereqs: Object.freeze(['siege_artillery_powder', 'bessemer_steel']),
    effects: Object.freeze({
      attackMult: 1.2,
      unlockUnits: Object.freeze(['field_cannon']),
      unlockBuildings: Object.freeze(['siege_tank_factory']),
    }),
    desc: 'Precision-bored steel barrels and explosive shells dramatically extend artillery range and accuracy.',
  }),
  Object.freeze({
    id: 'mechanized_textiles',
    eraId: 'industrial_steam',
    name: 'Mechanized Textiles & Looms',
    category: 'economy',
    cost: Object.freeze({ science: 620, wood: 260, iron: 260, gold: 300 }),
    researchTicks: 640,
    prereqs: Object.freeze(['steam_engine', 'crop_rotation']),
    effects: Object.freeze({ gatherSpeedMult: 1.16, popCapBonus: 18 }),
    desc: 'Power looms and interchangeable machine parts launch factory-scale consumer manufacturing.',
  }),

  // ── Era 6 (part 1): Modern & Information — oil/electric ───────────────────────────────────────
  Object.freeze({
    id: 'internal_combustion',
    eraId: 'modern_information',
    name: 'Internal Combustion Engine',
    category: 'transit',
    cost: Object.freeze({ science: 1050, iron: 500, oil: 350, gold: 500 }),
    researchTicks: 800,
    prereqs: Object.freeze(['oil_refining', 'machine_tools', 'bessemer_steel']),
    effects: Object.freeze({
      moveSpeedMult: 1.24,
      transitCapMult: 1.28,
      unlockUnits: Object.freeze(['armored_car', 'merchant_truck']),
      unlockTransitTier: 'motor_highways',
    }),
    desc: 'Compact petroleum engines power motor trucks, buses, and fast wheeled reconnaissance vehicles.',
  }),
  Object.freeze({
    id: 'assembly_line',
    eraId: 'modern_information',
    name: 'Moving Assembly Line',
    category: 'industry',
    cost: Object.freeze({ science: 1120, iron: 560, oil: 320, gold: 550 }),
    researchTicks: 820,
    prereqs: Object.freeze(['mechanized_textiles', 'internal_combustion']),
    effects: Object.freeze({ buildSpeedMult: 1.28, gatherSpeedMult: 1.18 }),
    desc: 'Standardized conveyor workflows slash fabrication time for vehicles, machinery, and structures.',
  }),
  Object.freeze({
    id: 'haber_bosch_fertilizer',
    eraId: 'modern_information',
    name: 'Haber-Bosch Nitrogen Synthesis',
    category: 'economy',
    cost: Object.freeze({ science: 1100, oil: 380, iron: 400, gold: 520 }),
    researchTicks: 810,
    prereqs: Object.freeze(['electrification_grid', 'industrial_chemistry', 'crop_rotation']),
    effects: Object.freeze({ gatherSpeedMult: 1.25, popCapBonus: 35 }),
    desc: 'High-pressure catalytic ammonia synthesis multiplies global crop yields and urban population limits.',
  }),
  Object.freeze({
    id: 'precision_optics',
    eraId: 'modern_information',
    name: 'Precision Telescopic Optics',
    category: 'military',
    cost: Object.freeze({ science: 1140, iron: 460, oil: 280, gold: 560 }),
    researchTicks: 830,
    prereqs: Object.freeze(['rifled_barrels', 'electrification_grid']),
    effects: Object.freeze({
      attackMult: 1.16,
      unlockUnits: Object.freeze(['sniper']),
    }),
    desc: 'Calibrated reticle optics and match-grade ammunition enable long-range marksman snipers.',
  }),
  Object.freeze({
    id: 'automatic_firearms',
    eraId: 'modern_information',
    name: 'Automatic Firearms',
    category: 'military',
    cost: Object.freeze({ science: 1180, iron: 580, oil: 340, gold: 580 }),
    researchTicks: 850,
    prereqs: Object.freeze(['rifled_barrels', 'assembly_line']),
    effects: Object.freeze({
      attackMult: 1.18,
      unlockUnits: Object.freeze(['machine_gunner']),
    }),
    desc: 'Belt-fed water- and air-cooled machine guns unleash devastating sustained suppressive fire.',
  }),
  Object.freeze({
    id: 'armored_warfare',
    eraId: 'modern_information',
    name: 'Combined-Arms Armored Warfare',
    category: 'military',
    cost: Object.freeze({ science: 1200, iron: 650, oil: 450, gold: 600 }),
    researchTicks: 860,
    prereqs: Object.freeze(['rifled_artillery', 'internal_combustion', 'assembly_line']),
    effects: Object.freeze({
      attackMult: 1.22,
      armorBonus: 3,
      unlockUnits: Object.freeze(['battle_tank']),
    }),
    desc: 'Tracked main battle tanks paired with radio-coordinated doctrine break entrenched defensive lines.',
  }),
  Object.freeze({
    id: 'mechanized_warfare',
    eraId: 'modern_information',
    name: 'Mechanized Infantry Doctrine',
    category: 'military',
    cost: Object.freeze({ science: 1260, iron: 680, oil: 480, gold: 640 }),
    researchTicks: 880,
    prereqs: Object.freeze(['armored_warfare', 'automatic_firearms']),
    effects: Object.freeze({
      moveSpeedMult: 1.14,
      armorBonus: 2,
      unlockUnits: Object.freeze(['mechanized_infantry']),
    }),
    desc: 'Autocannon-equipped armored fighting vehicles carry rifle squads at tank speed across contested terrain.',
  }),
  Object.freeze({
    id: 'electrification_grid',
    eraId: 'modern_information',
    name: 'AC Electrification Grid',
    category: 'science',
    cost: Object.freeze({ science: 1150, iron: 480, oil: 360, gold: 580 }),
    researchTicks: 830,
    prereqs: Object.freeze(['telegraph_comms', 'steam_engine', 'bessemer_steel']),
    effects: Object.freeze({ scienceRateMult: 1.25, buildSpeedMult: 1.18, transitCapMult: 1.2 }),
    desc: 'High-voltage alternating-current grids power electric transit, round-the-clock factories, and labs.',
  }),
  Object.freeze({
    id: 'commercial_aviation',
    eraId: 'modern_information',
    name: 'Commercial Aviation',
    category: 'transit',
    cost: Object.freeze({ science: 1250, iron: 520, oil: 500, gold: 680 }),
    researchTicks: 880,
    prereqs: Object.freeze(['internal_combustion', 'aluminum_smelting']),
    effects: Object.freeze({
      moveSpeedMult: 1.2,
      transitCapMult: 1.3,
      unlockTransitTier: 'air_corridors',
    }),
    desc: 'Pressurized monoplanes and turbine propulsion shrink continental travel to hours.',
  }),

  // ── Era 6 (part 2): Modern & Information — silicon ───────────────────────────────────────
  Object.freeze({
    id: 'semiconductor_fab',
    eraId: 'modern_information',
    name: 'Microchip & Cleanroom Fabs',
    category: 'science',
    cost: Object.freeze({ science: 1700, gold: 950, oil: 500, iron: 600 }),
    researchTicks: 960,
    prereqs: Object.freeze(['optical_lithography', 'assembly_line']),
    effects: Object.freeze({ scienceRateMult: 1.32, buildSpeedMult: 1.15 }),
    desc: 'Cleanroom silicon wafer fabs pack millions of transistors onto integrated circuits.',
  }),
  Object.freeze({
    id: 'photolithography',
    eraId: 'modern_information',
    name: 'EUV Lithography Machines',
    category: 'industry',
    cost: Object.freeze({ science: 1850, gold: 1100, compute: 250 }),
    researchTicks: 1000,
    prereqs: Object.freeze(['semiconductor_fab', 'carbon_fiber_composites']),
    effects: Object.freeze({ scienceRateMult: 1.28, gatherSpeedMult: 1.2 }),
    desc: 'Extreme-ultraviolet optics etch nanometer-scale logic gates, exponentially scaling compute density.',
  }),
  Object.freeze({
    id: 'internet_protocols',
    eraId: 'modern_information',
    name: 'Global Internet Protocols',
    category: 'science',
    cost: Object.freeze({ science: 1750, gold: 900, compute: 200 }),
    researchTicks: 960,
    prereqs: Object.freeze(['semiconductor_fab', 'glassblowing_chemistry']),
    effects: Object.freeze({ scienceRateMult: 1.25, transitCapMult: 1.22 }),
    desc: 'Packet-switched fiber networks link laboratories, markets, and real-time freight telemetry.',
  }),
  Object.freeze({
    id: 'gps_logistics',
    eraId: 'modern_information',
    name: 'GPS Precision Logistics',
    category: 'transit',
    cost: Object.freeze({ science: 1900, gold: 1050, oil: 550, compute: 300 }),
    researchTicks: 1020,
    prereqs: Object.freeze(['rocketry_satellites', 'internet_protocols', 'containerization']),
    effects: Object.freeze({
      moveSpeedMult: 1.22,
      transitCapMult: 1.3,
      unlockUnits: Object.freeze(['artillery']),
      unlockTransitTier: 'smart_freight',
    }),
    desc: 'Satellite positioning optimizes container routing, fleet dispatch, and precision long-range artillery.',
  }),
  Object.freeze({
    id: 'automated_warehousing',
    eraId: 'modern_information',
    name: 'Automated Warehousing',
    category: 'economy',
    cost: Object.freeze({ science: 1800, iron: 750, gold: 1000, compute: 280 }),
    researchTicks: 980,
    prereqs: Object.freeze(['assembly_line', 'internet_protocols']),
    effects: Object.freeze({ gatherSpeedMult: 1.24, transitCapMult: 1.28, buildSpeedMult: 1.2 }),
    desc: 'Robotic cranes, barcode scanning, and algorithmic inventory control eliminate supply bottlenecks.',
  }),
  Object.freeze({
    id: 'composite_armor',
    eraId: 'modern_information',
    name: 'Chobham Composite Armor',
    category: 'military',
    cost: Object.freeze({ science: 1950, iron: 850, oil: 600, compute: 300 }),
    researchTicks: 1040,
    prereqs: Object.freeze(['armored_warfare', 'carbon_fiber_composites']),
    effects: Object.freeze({ armorBonus: 4, attackMult: 1.18 }),
    desc: 'Layered ceramic-titanium matrices and reactive plating shield modern armored formations.',
  }),
  Object.freeze({
    id: 'railgun_ballistics',
    eraId: 'ai_singularity',
    name: 'EM Railgun Ballistics',
    category: 'military',
    cost: Object.freeze({ science: 2100, iron: 900, gold: 1200, compute: 400 }),
    researchTicks: 1060,
    prereqs: Object.freeze(['precision_optics', 'metamaterials_superconductors']),
    effects: Object.freeze({
      attackMult: 1.22,
      unlockUnits: Object.freeze(['rail_sniper']),
    }),
    desc: 'Pulsed Lorentz-force accelerators fire hypersonic flechettes that pierce heavy armor at extreme range.',
  }),
  Object.freeze({
    id: 'antigrav_propulsion',
    eraId: 'ai_singularity',
    name: 'Antigrav Skimmer Propulsion',
    category: 'military',
    cost: Object.freeze({ science: 2250, iron: 950, gold: 1350, compute: 480 }),
    researchTicks: 1080,
    prereqs: Object.freeze(['mechanized_warfare', 'composite_armor', 'metamaterials_superconductors']),
    effects: Object.freeze({
      moveSpeedMult: 1.2,
      attackMult: 1.15,
      unlockUnits: Object.freeze(['hover_cavalry']),
    }),
    desc: 'Vectored magnetic-repulsion skimmers glide effortlessly over terrain for rapid plasma-carbine raids.',
  }),


  // ── Wave 12E: Classic Age of Empires Roster Techs (Eras 2–5) ──────────────
  Object.freeze({
    id: 'phalanx_pikes',
    eraId: 'iron_classical',
    name: 'Phalanx Pikes & Skirmishers',
    category: 'military',
    cost: Object.freeze({ science: 195, wood: 120, iron: 75 }),
    researchTicks: 410,
    prereqs: Object.freeze(['tribal_spears', 'iron_smelting']),
    effects: Object.freeze({
      attackMult: 1.1,
      unlockUnits: Object.freeze(['pikeman', 'skirmisher']),
    }),
    desc: 'Long iron-tipped pikes halt cavalry charges while shield-bearing skirmishers counter enemy bowmen.',
  }),
  Object.freeze({
    id: 'desert_warfare',
    eraId: 'iron_classical',
    name: 'Desert & Exotic Mounted Warfare',
    category: 'military',
    cost: Object.freeze({ science: 230, food: 160, wood: 110, gold: 100 }),
    researchTicks: 450,
    prereqs: Object.freeze(['equestrian_archery', 'wheel_and_chariotry']),
    effects: Object.freeze({
      moveSpeedMult: 1.08,
      unlockUnits: Object.freeze(['camel_rider', 'camel_archer', 'war_elephant']),
    }),
    desc: 'Specialized camel cavalry and armored war elephants dominate arid frontiers and shatter horse lines.',
  }),
  Object.freeze({
    id: 'steel_crossbows',
    eraId: 'medieval_feudal',
    name: 'Steel Crossbows & Champions',
    category: 'military',
    cost: Object.freeze({ science: 365, wood: 160, iron: 160, gold: 130 }),
    researchTicks: 530,
    prereqs: Object.freeze(['archery_fletching', 'iron_smelting']),
    effects: Object.freeze({
      attackMult: 1.12,
      armorBonus: 1,
      unlockUnits: Object.freeze(['crossbowman', 'champion']),
    }),
    desc: 'Windlass-drawn steel crossbows and heavy two-handed swordsmen anchor elite medieval armies.',
  }),
  Object.freeze({
    id: 'siege_engineering',
    eraId: 'iron_classical',
    name: 'Siege Engineering',
    category: 'military',
    cost: Object.freeze({ science: 240, wood: 220, stone: 140, iron: 100 }),
    researchTicks: 460,
    prereqs: Object.freeze(['masonry_walls', 'iron_smelting']),
    effects: Object.freeze({
      buildSpeedMult: 1.1,
      unlockUnits: Object.freeze(['battering_ram', 'mangonel', 'trebuchet']),
    }),
    desc: 'Iron-shod battering rams break walls and gates; mangonels and trebuchets follow in the Medieval Age.',
  }),
  Object.freeze({
    id: 'heavy_cavalry_chivalry',
    eraId: 'medieval_feudal',
    name: 'Heavy Cavalry & Chivalry',
    category: 'military',
    cost: Object.freeze({ science: 410, food: 220, iron: 190, gold: 180 }),
    researchTicks: 570,
    prereqs: Object.freeze(['stirrups_barding', 'heavy_plow_stirrup']),
    effects: Object.freeze({
      attackMult: 1.14,
      armorBonus: 2,
      unlockUnits: Object.freeze(['hussar', 'paladin']),
    }),
    desc: 'Feudal knightly orders field swift raiding hussars alongside heavily armored paladin shock lancers.',
  }),
  Object.freeze({
    id: 'monastic_orders',
    eraId: 'medieval_feudal',
    name: 'Monastic Orders & Trade Guilds',
    category: 'economy',
    cost: Object.freeze({ science: 340, wood: 140, gold: 175 }),
    researchTicks: 510,
    prereqs: Object.freeze(['coinage_markets', 'pottery_kilns']),
    effects: Object.freeze({
      scienceRateMult: 1.12,
      transitCapMult: 1.18,
      unlockUnits: Object.freeze(['monk', 'trade_cart']),
    }),
    desc: 'Monasteries train battlefield healers while chartered merchant guilds dispatch gold-bearing trade carts.',
  }),
  Object.freeze({
    id: 'greek_fire_naval',
    eraId: 'medieval_feudal',
    name: 'Greek Fire & Naval Warfare',
    category: 'military',
    cost: Object.freeze({ science: 430, wood: 240, iron: 170, gold: 190 }),
    researchTicks: 580,
    prereqs: Object.freeze(['sailing_shipwrighting', 'glassblowing_chemistry']),
    effects: Object.freeze({
      attackMult: 1.12,
      unlockUnits: Object.freeze(['fire_ship']),
    }),
    desc: 'Incendiary fire ships, long-range cannon galleons, and troop transports secure maritime supremacy.',
  }),
  Object.freeze({
    id: 'siege_artillery_powder',
    eraId: 'gunpowder_maritime',
    name: 'Siege Powder & Grenadiers',
    category: 'military',
    cost: Object.freeze({ science: 685, iron: 360, wood: 200, gold: 330 }),
    researchTicks: 690,
    prereqs: Object.freeze(['black_powder_handgonnes', 'siege_engineering']),
    effects: Object.freeze({
      attackMult: 1.15,
      unlockUnits: Object.freeze(['bombard_cannon', 'grenadier']),
    }),
    desc: 'Heavy siege bombard cannons and fused-grenade assault infantry demolish stone ramparts and massed ranks.',
  }),
  Object.freeze({
    id: 'anti_armor_rockets',
    eraId: 'modern_information',
    name: 'Anti-Armor Rockets',
    category: 'military',
    cost: Object.freeze({ science: 1220, iron: 600, oil: 380, gold: 610 }),
    researchTicks: 860,
    prereqs: Object.freeze(['rifled_artillery', 'armored_warfare']),
    effects: Object.freeze({
      attackMult: 1.16,
      unlockUnits: Object.freeze(['anti_tank_squad']),
    }),
    desc: 'Shoulder-fired shaped-charge rocket launchers empower infantry squads to neutralize heavy tanks.',
  }),


  // ── Wave 14A: Rise of Nations Units, Fortifications & Wonders Techs ────────
  Object.freeze({
    id: 'world_wonders_monuments',
    eraId: 'bronze_age',
    name: 'Monumental Architecture',
    category: 'economy',
    cost: Object.freeze({ science: 130, stone: 140, gold: 80 }),
    researchTicks: 350,
    prereqs: Object.freeze(['masonry_walls']),
    effects: Object.freeze({
      buildSpeedMult: 1.1,
      unlockBuildings: Object.freeze(['wonder_pyramids', 'wonder_colossus']),
    }),
    desc: 'Colossal stone-and-bronze engineering projects inspire national prestige and unlock ancient World Wonders.',
  }),
  Object.freeze({
    id: 'military_command',
    eraId: 'iron_classical',
    name: 'Military Command & Grand Arenas',
    category: 'military',
    cost: Object.freeze({ science: 235, stone: 150, iron: 90, gold: 130 }),
    researchTicks: 460,
    prereqs: Object.freeze(['world_wonders_monuments', 'coinage_markets']),
    effects: Object.freeze({
      attackMult: 1.08,
      armorBonus: 1,
      unlockUnits: Object.freeze(['general']),
      unlockBuildings: Object.freeze(['wonder_colosseum', 'wonder_terracotta_army']),
    }),
    desc: 'Field generals coordinate combined-arms tactics while grand classical monuments project imperial power.',
  }),
  Object.freeze({
    id: 'espionage_craft',
    eraId: 'medieval_feudal',
    name: 'Espionage & Intelligence Networks',
    category: 'science',
    cost: Object.freeze({ science: 380, gold: 210, iron: 90 }),
    researchTicks: 540,
    prereqs: Object.freeze(['military_command', 'printing_press']),
    effects: Object.freeze({
      scienceRateMult: 1.08,
      unlockUnits: Object.freeze(['spy']),
    }),
    desc: 'Clandestine courier rings and covert spies gather intelligence, bribe enemy formations, and disrupt rivals.',
  }),
  Object.freeze({
    id: 'logistics_supply_trains',
    eraId: 'medieval_feudal',
    name: 'Logistics & Supply Trains',
    category: 'transit',
    cost: Object.freeze({ science: 400, wood: 200, food: 180, gold: 160 }),
    researchTicks: 560,
    prereqs: Object.freeze(['paved_stone_roads', 'monastic_orders']),
    effects: Object.freeze({
      transitCapMult: 1.15,
      unlockUnits: Object.freeze(['supply_wagon']),
      unlockBuildings: Object.freeze(['wonder_versailles']),
    }),
    desc: 'Organized supply wagons sustain armies deep inside hostile territory and prevent border attrition.',
  }),
  Object.freeze({
    id: 'incendiary_warfare',
    eraId: 'modern_information',
    name: 'Incendiary & Special Operations',
    category: 'military',
    cost: Object.freeze({ science: 1240, iron: 540, oil: 440, gold: 600 }),
    researchTicks: 860,
    prereqs: Object.freeze(['siege_artillery_powder', 'automatic_firearms']),
    effects: Object.freeze({
      attackMult: 1.12,
      unlockUnits: Object.freeze(['flamethrower', 'commando']),
    }),
    desc: 'Pressurized fuel projectors and covert commando teams storm bunkers and sabotage high-value targets.',
  }),
  Object.freeze({
    id: 'flak_air_defense',
    eraId: 'modern_information',
    name: 'Flak & Radar Air Defense',
    category: 'military',
    cost: Object.freeze({ science: 1260, iron: 600, oil: 360, gold: 620 }),
    researchTicks: 870,
    prereqs: Object.freeze(['rifled_artillery', 'radio_vacuum_tubes', 'commercial_aviation']),
    effects: Object.freeze({
      armorBonus: 2,
      unlockUnits: Object.freeze(['aa_gun']),
      unlockBuildings: Object.freeze(['air_defense_turret']),
    }),
    desc: 'Radar-directed flak batteries and mobile anti-air cannons shield cities and armor columns from air raids.',
  }),
  Object.freeze({
    id: 'rotary_aviation',
    eraId: 'modern_information',
    name: 'Rotary-Wing Gunship Aviation',
    category: 'military',
    cost: Object.freeze({ science: 1320, iron: 620, oil: 520, gold: 680 }),
    researchTicks: 890,
    prereqs: Object.freeze(['commercial_aviation', 'anti_armor_rockets']),
    effects: Object.freeze({
      moveSpeedMult: 1.1,
      unlockUnits: Object.freeze(['attack_helicopter']),
    }),
    desc: 'Turboshaft rotorcraft armed with anti-tank missiles hover low over terrain to hunt enemy armor.',
  }),
  Object.freeze({
    id: 'carrier_doctrine',
    eraId: 'modern_information',
    name: 'Fleet Carrier Doctrine',
    category: 'military',
    cost: Object.freeze({ science: 1350, iron: 720, oil: 560, gold: 720 }),
    researchTicks: 910,
    prereqs: Object.freeze(['commercial_aviation', 'bessemer_steel', 'radio_vacuum_tubes']),
    effects: Object.freeze({
      attackMult: 1.1,
      unlockUnits: Object.freeze(['aircraft_carrier']),
    }),
    desc: 'Floating airfields project global naval air power across oceans and contested coastal theaters.',
  }),
  Object.freeze({
    id: 'strategic_missiles',
    eraId: 'modern_information',
    name: 'Strategic Missiles & Particle Physics',
    category: 'science',
    cost: Object.freeze({ science: 2200, iron: 950, oil: 650, gold: 1400, compute: 520 }),
    researchTicks: 1080,
    prereqs: Object.freeze(['rocketry_satellites', 'nuclear_fission', 'gps_logistics']),
    effects: Object.freeze({
      scienceRateMult: 1.2,
      unlockBuildings: Object.freeze(['missile_silo', 'wonder_supercollider']),
    }),
    desc: 'Hardened ballistic missile silos and superconducting particle rings crown late-information-age superpowers.',
  }),

  // ── Era 7: AI & Singularity Age ────────────────────────────────────────────
  Object.freeze({
    id: 'transformer_neural_nets',
    eraId: 'ai_singularity',
    name: 'Transformer Neural Networks',
    category: 'science',
    cost: Object.freeze({ science: 2600, compute: 700, gold: 1400 }),
    researchTicks: 1120,
    prereqs: Object.freeze(['photolithography', 'internet_protocols']),
    effects: Object.freeze({ scienceRateMult: 1.4, transitCapMult: 1.25 }),
    desc: 'Large-scale attention architectures unify reasoning, materials discovery, and city-wide routing.',
  }),
  Object.freeze({
    id: 'autonomous_robotics_fabs',
    eraId: 'ai_singularity',
    name: 'Autonomous Robotics Fabs',
    category: 'industry',
    cost: Object.freeze({ science: 2800, compute: 850, iron: 1000, gold: 1600 }),
    researchTicks: 1180,
    prereqs: Object.freeze(['transformer_neural_nets', 'automated_warehousing']),
    effects: Object.freeze({
      gatherSpeedMult: 1.35,
      buildSpeedMult: 1.4,
      unlockBuildings: Object.freeze(['drone_hangar']),
    }),
    desc: 'Lights-out robotic factories manufacture precision hardware, drones, and modular infrastructure nonstop.',
  }),
  Object.freeze({
    id: 'fusion_power_grid',
    eraId: 'ai_singularity',
    name: 'Compact Fusion Power Grid',
    category: 'economy',
    cost: Object.freeze({ science: 3000, compute: 950, iron: 1100, gold: 1800 }),
    researchTicks: 1220,
    prereqs: Object.freeze(['nuclear_fission', 'metamaterials_superconductors', 'transformer_neural_nets']),
    effects: Object.freeze({
      popCapBonus: 80,
      gatherSpeedMult: 1.3,
      buildSpeedMult: 1.25,
      unlockBuildings: Object.freeze(['arcology']),
      unlockTransitTier: 'maglev_hyperloop',
    }),
    desc: 'AI-stabilized magnetic confinement fusion supplies abundant zero-carbon energy to arcologies and maglevs.',
  }),
  Object.freeze({
    id: 'orbital_drone_swarms',
    eraId: 'ai_singularity',
    name: 'Orbital Drone Swarms',
    category: 'military',
    cost: Object.freeze({ science: 3100, compute: 1050, iron: 1000, gold: 1900 }),
    researchTicks: 1240,
    prereqs: Object.freeze(['autonomous_robotics_fabs', 'gps_logistics', 'composite_armor']),
    effects: Object.freeze({
      attackMult: 1.3,
      moveSpeedMult: 1.25,
      unlockUnits: Object.freeze(['autonomous_drone']),
    }),
    desc: 'Coordinated autonomous aerial swarms deliver real-time reconnaissance and pinpoint energy strikes.',
  }),
  Object.freeze({
    id: 'self_improving_agi',
    eraId: 'ai_singularity',
    name: 'Self-Improving AGI',
    category: 'science',
    cost: Object.freeze({ science: 3600, compute: 1400, gold: 2200 }),
    researchTicks: 1320,
    prereqs: Object.freeze(['transformer_neural_nets', 'fusion_power_grid', 'biotech_crispr']),
    effects: Object.freeze({ scienceRateMult: 1.6, transitCapMult: 1.4, moveSpeedMult: 1.2 }),
    desc: 'Recursive algorithmic optimization compresses decades of physics, logistics, and engineering breakthroughs.',
  }),
  Object.freeze({
    id: 'singularity_core',
    eraId: 'ai_singularity',
    name: 'Singularity Core',
    category: 'military',
    cost: Object.freeze({ science: 4500, compute: 2000, gold: 3000, iron: 1500 }),
    researchTicks: 1500,
    prereqs: Object.freeze(['self_improving_agi', 'orbital_drone_swarms', 'orbital_infrastructure']),
    effects: Object.freeze({
      attackMult: 1.4,
      armorBonus: 6,
      popCapBonus: 100,
      scienceRateMult: 1.5,
      unlockUnits: Object.freeze(['singularity_mech']),
      unlockTransitTier: 'quantum_transit',
    }),
    desc: 'A planetary superintelligence core harmonizes post-scarcity transit and deploys apex singularity mechs.',
  }),

  // ── Master Historical Tree Landmarks (Materials, Energy, Compute, Logistics & Civics) ──
  // Era 1: Bronze Age
  Object.freeze({
    id: 'writing_recordkeeping',
    eraId: 'bronze_age',
    name: 'Writing & Recordkeeping',
    category: 'civic',
    cost: Object.freeze({ science: 80, food: 65, wood: 45 }),
    researchTicks: 290,
    prereqs: Object.freeze(['pottery_kilns']),
    effects: Object.freeze({ scienceRateMult: 1.15, popCapBonus: 6 }),
    desc: 'Clay tablets and scripts record harvests, laws, and trade ledgers, preserving knowledge across generations.',
  }),
  Object.freeze({
    id: 'sailing_shipwrighting',
    eraId: 'bronze_age',
    name: 'Sailing & Shipwrighting',
    category: 'transit',
    cost: Object.freeze({ science: 90, wood: 110, food: 50 }),
    researchTicks: 310,
    prereqs: Object.freeze(['woven_baskets', 'stone_axes']),
    effects: Object.freeze({ moveSpeedMult: 1.08, transitCapMult: 1.18 }),
    desc: 'Plank-built hulls and woven square sails open rivers and coastal waters to bulk trade and exploration.',
  }),
  Object.freeze({
    id: 'law_codes',
    eraId: 'bronze_age',
    name: 'Codified Law & Statecraft',
    category: 'civic',
    cost: Object.freeze({ science: 115, stone: 80, gold: 40 }),
    researchTicks: 340,
    prereqs: Object.freeze(['writing_recordkeeping', 'irrigation_canals']),
    effects: Object.freeze({ popCapBonus: 10, buildSpeedMult: 1.08 }),
    desc: 'Written legal codes standardize property, contracts, and public order across growing city-states.',
  }),

  // Era 2: Iron & Classical Age
  Object.freeze({
    id: 'mathematics_astronomy',
    eraId: 'iron_classical',
    name: 'Mathematics & Astronomy',
    category: 'science',
    cost: Object.freeze({ science: 190, gold: 95, stone: 80 }),
    researchTicks: 400,
    prereqs: Object.freeze(['writing_recordkeeping', 'law_codes']),
    effects: Object.freeze({ scienceRateMult: 1.16, buildSpeedMult: 1.08 }),
    desc: 'Geometry, arithmetic, and celestial calendars power precision surveying, architecture, and navigation.',
  }),
  Object.freeze({
    id: 'democracy_civic_law',
    eraId: 'iron_classical',
    name: 'Democracy & Civic Institutions',
    category: 'civic',
    cost: Object.freeze({ science: 210, gold: 120, food: 100 }),
    researchTicks: 430,
    prereqs: Object.freeze(['law_codes', 'writing_recordkeeping']),
    effects: Object.freeze({ scienceRateMult: 1.15, popCapBonus: 14, gatherSpeedMult: 1.08 }),
    desc: 'Citizen assemblies, open debate, and public courts align state governance with civic participation.',
  }),
  Object.freeze({
    id: 'hydraulic_concrete',
    eraId: 'iron_classical',
    name: 'Hydraulic Concrete',
    category: 'industry',
    cost: Object.freeze({ science: 215, stone: 180, iron: 60 }),
    researchTicks: 440,
    prereqs: Object.freeze(['masonry_walls', 'aqueduct_engineering']),
    effects: Object.freeze({ buildSpeedMult: 1.15, armorBonus: 1, popCapBonus: 10 }),
    desc: 'Volcanic-ash concrete sets even underwater, enabling monumental domes, harbors, and deep foundations.',
  }),
  Object.freeze({
    id: 'glassblowing_chemistry',
    eraId: 'iron_classical',
    name: 'Glassblowing & Early Optics',
    category: 'industry',
    cost: Object.freeze({ science: 205, stone: 120, iron: 70 }),
    researchTicks: 420,
    prereqs: Object.freeze(['pottery_kilns', 'iron_smelting']),
    effects: Object.freeze({ scienceRateMult: 1.1, gatherSpeedMult: 1.06 }),
    desc: 'Clear blown glass vessels and polished lenses lay the material foundation for laboratory chemistry and optics.',
  }),

  // Era 3: Medieval Age
  Object.freeze({
    id: 'blast_furnace',
    eraId: 'medieval_feudal',
    name: 'Blast Furnace & Cast Iron',
    category: 'industry',
    cost: Object.freeze({ science: 360, iron: 180, stone: 160, wood: 140 }),
    researchTicks: 540,
    prereqs: Object.freeze(['iron_smelting', 'watermills']),
    effects: Object.freeze({ gatherSpeedMult: 1.12, buildSpeedMult: 1.14, armorBonus: 1 }),
    desc: 'Water-powered bellows drive furnaces hot enough to liquefy iron for mass casting and crucible steel.',
  }),
  Object.freeze({
    id: 'banking_bookkeeping',
    eraId: 'medieval_feudal',
    name: 'Banking & Double-Entry Bookkeeping',
    category: 'civic',
    cost: Object.freeze({ science: 340, gold: 210, food: 120 }),
    researchTicks: 510,
    prereqs: Object.freeze(['coinage_markets', 'writing_recordkeeping']),
    effects: Object.freeze({ transitCapMult: 1.18, scienceRateMult: 1.1, popCapBonus: 10 }),
    desc: 'Double-entry ledgers, bills of exchange, and merchant banks mobilize capital across continental trade networks.',
  }),
  Object.freeze({
    id: 'magnetic_compass',
    eraId: 'medieval_feudal',
    name: 'Magnetic Compass & Canal Locks',
    category: 'transit',
    cost: Object.freeze({ science: 350, iron: 130, wood: 160, gold: 130 }),
    researchTicks: 520,
    prereqs: Object.freeze(['sailing_shipwrighting', 'iron_smelting', 'mathematics_astronomy']),
    effects: Object.freeze({ moveSpeedMult: 1.1, transitCapMult: 1.18 }),
    desc: 'Lodestone compasses, sternpost rudders, and pound locks unlock all-weather sea headings and inland barges.',
  }),

  // Era 4: Gunpowder & Maritime Age
  Object.freeze({
    id: 'scientific_method',
    eraId: 'gunpowder_maritime',
    name: 'Scientific Method & Precision Optics',
    category: 'science',
    cost: Object.freeze({ science: 520, gold: 280, iron: 140 }),
    researchTicks: 620,
    prereqs: Object.freeze(['printing_press', 'glassblowing_chemistry', 'mathematics_astronomy']),
    effects: Object.freeze({ scienceRateMult: 1.25 }),
    desc: 'Controlled experimentation, calculus, telescopes, and microscopes turn invention into systematic discovery.',
  }),
  Object.freeze({
    id: 'coal_coke_smelting',
    eraId: 'gunpowder_maritime',
    name: 'Coal Mining & Coke Smelting',
    category: 'industry',
    cost: Object.freeze({ science: 510, iron: 260, stone: 240, gold: 220 }),
    researchTicks: 610,
    prereqs: Object.freeze(['blast_furnace', 'watermills']),
    effects: Object.freeze({ gatherSpeedMult: 1.16, buildSpeedMult: 1.14 }),
    desc: 'Deep coal seams and purified coke break the wood-charcoal bottleneck, supplying intense industrial heat.',
  }),
  Object.freeze({
    id: 'constitutional_law',
    eraId: 'gunpowder_maritime',
    name: 'Constitutional Governance & Patents',
    category: 'civic',
    cost: Object.freeze({ science: 530, gold: 320, food: 180 }),
    researchTicks: 630,
    prereqs: Object.freeze(['democracy_civic_law', 'printing_press', 'banking_bookkeeping']),
    effects: Object.freeze({ scienceRateMult: 1.18, popCapBonus: 18, transitCapMult: 1.14 }),
    desc: 'Representative charters, independent courts, and inventor patents unlock sustained industrial investment.',
  }),
  Object.freeze({
    id: 'industrial_chemistry',
    eraId: 'gunpowder_maritime',
    name: 'Industrial Chemistry & Acids',
    category: 'industry',
    cost: Object.freeze({ science: 560, iron: 220, stone: 200, gold: 260 }),
    researchTicks: 650,
    prereqs: Object.freeze(['scientific_method', 'coal_coke_smelting']),
    effects: Object.freeze({ gatherSpeedMult: 1.12, scienceRateMult: 1.14 }),
    desc: 'Lead-chamber sulfuric acid, alkali refining, and quantitative chemistry launch modern materials production.',
  }),

  // Era 5: Industrial & Steam Age
  Object.freeze({
    id: 'machine_tools',
    eraId: 'industrial_steam',
    name: 'Machine Tools & Precision Parts',
    category: 'industry',
    cost: Object.freeze({ science: 690, iron: 380, gold: 340 }),
    researchTicks: 730,
    prereqs: Object.freeze(['steam_engine', 'mechanized_textiles']),
    effects: Object.freeze({ buildSpeedMult: 1.18, gatherSpeedMult: 1.12 }),
    desc: 'Precision lathes, milling machines, and gauges make standardized, interchangeable metal parts at scale.',
  }),
  Object.freeze({
    id: 'portland_cement',
    eraId: 'industrial_steam',
    name: 'Portland Cement & Concrete',
    category: 'industry',
    cost: Object.freeze({ science: 680, stone: 420, iron: 320, gold: 300 }),
    researchTicks: 720,
    prereqs: Object.freeze(['hydraulic_concrete', 'bessemer_steel']),
    effects: Object.freeze({ buildSpeedMult: 1.18, popCapBonus: 20, armorBonus: 2 }),
    desc: 'Kiln-fired Portland cement reinforced with steel rebar supports massive bridges, dams, and urban towers.',
  }),
  Object.freeze({
    id: 'germ_theory_vaccines',
    eraId: 'industrial_steam',
    name: 'Germ Theory, Vaccines & Sanitation',
    category: 'civic',
    cost: Object.freeze({ science: 670, food: 260, gold: 340 }),
    researchTicks: 710,
    prereqs: Object.freeze(['scientific_method', 'industrial_chemistry', 'aqueduct_engineering']),
    effects: Object.freeze({ popCapBonus: 28, gatherSpeedMult: 1.1 }),
    desc: 'Microbiology, clean water mains, antiseptics, and vaccines curb epidemics and double life expectancy.',
  }),
  Object.freeze({
    id: 'public_education',
    eraId: 'industrial_steam',
    name: 'Universal Public Education',
    category: 'civic',
    cost: Object.freeze({ science: 700, gold: 380, food: 240 }),
    researchTicks: 740,
    prereqs: Object.freeze(['constitutional_law', 'printing_press']),
    effects: Object.freeze({ scienceRateMult: 1.24, buildSpeedMult: 1.1 }),
    desc: 'Public schools and technical polytechnics train engineers, clerks, and scientists across the whole populace.',
  }),

  // Era 6: Modern & Information Age
  Object.freeze({
    id: 'oil_refining',
    eraId: 'modern_information',
    name: 'Petroleum Refining & Fuels',
    category: 'industry',
    cost: Object.freeze({ science: 980, iron: 440, oil: 280, gold: 460 }),
    researchTicks: 820,
    prereqs: Object.freeze(['industrial_chemistry', 'steam_engine']),
    effects: Object.freeze({ gatherSpeedMult: 1.16, transitCapMult: 1.14 }),
    desc: 'Fractional distillation cracks crude oil into gasoline, diesel, aviation fuel, and road asphalt.',
  }),
  Object.freeze({
    id: 'aluminum_smelting',
    eraId: 'modern_information',
    name: 'Aluminum Smelting',
    category: 'industry',
    cost: Object.freeze({ science: 1180, iron: 460, oil: 300, gold: 560 }),
    researchTicks: 870,
    prereqs: Object.freeze(['electrification_grid', 'industrial_chemistry']),
    effects: Object.freeze({ buildSpeedMult: 1.15, moveSpeedMult: 1.1, transitCapMult: 1.15 }),
    desc: 'Electrolytic refining turns abundant bauxite ore into lightweight, corrosion-proof aluminum for airframes and power grids.',
  }),
  Object.freeze({
    id: 'petrochemicals_plastics',
    eraId: 'modern_information',
    name: 'Plastics & Petrochemicals',
    category: 'industry',
    cost: Object.freeze({ science: 1160, oil: 440, iron: 380, gold: 540 }),
    researchTicks: 860,
    prereqs: Object.freeze(['oil_refining', 'industrial_chemistry']),
    effects: Object.freeze({ buildSpeedMult: 1.14, gatherSpeedMult: 1.12 }),
    desc: 'Refined hydrocarbons yield synthetic rubber, electrical insulation, nylon, and versatile engineered plastics.',
  }),
  Object.freeze({
    id: 'radio_vacuum_tubes',
    eraId: 'modern_information',
    name: 'Radio, Radar & Vacuum Tubes',
    category: 'science',
    cost: Object.freeze({ science: 1220, iron: 420, gold: 600, oil: 260 }),
    researchTicks: 880,
    prereqs: Object.freeze(['electrification_grid', 'telegraph_comms', 'glassblowing_chemistry']),
    effects: Object.freeze({ scienceRateMult: 1.18, transitCapMult: 1.12 }),
    desc: 'Vacuum-tube amplifiers enable wireless radio, long-range radar detection, and the first electronic computers.',
  }),
  Object.freeze({
    id: 'antibiotics_medicine',
    eraId: 'modern_information',
    name: 'Antibiotics & Modern Medicine',
    category: 'civic',
    cost: Object.freeze({ science: 1240, food: 380, oil: 260, gold: 620 }),
    researchTicks: 890,
    prereqs: Object.freeze(['germ_theory_vaccines', 'industrial_chemistry']),
    effects: Object.freeze({ popCapBonus: 36, gatherSpeedMult: 1.12 }),
    desc: 'Penicillin and clinical pharmacology conquer bacterial infection and safeguard urban and military manpower.',
  }),
  Object.freeze({
    id: 'nuclear_fission',
    eraId: 'modern_information',
    name: 'Nuclear Physics & Fission Power',
    category: 'industry',
    cost: Object.freeze({ science: 1420, iron: 620, oil: 360, gold: 780 }),
    researchTicks: 940,
    prereqs: Object.freeze(['electrification_grid', 'radio_vacuum_tubes', 'scientific_method']),
    effects: Object.freeze({ buildSpeedMult: 1.18, scienceRateMult: 1.2, popCapBonus: 25 }),
    desc: 'Controlled fission reactors unlock ultra-dense baseload electricity and atomic-age physics.',
  }),
  Object.freeze({
    id: 'transistor',
    eraId: 'modern_information',
    name: 'The Transistor',
    category: 'science',
    cost: Object.freeze({ science: 1460, iron: 460, gold: 800, oil: 320 }),
    researchTicks: 950,
    prereqs: Object.freeze(['radio_vacuum_tubes', 'industrial_chemistry']),
    effects: Object.freeze({ scienceRateMult: 1.24, buildSpeedMult: 1.1 }),
    desc: 'Solid-state semiconductor switches replace fragile vacuum tubes, launching the entire digital electronics revolution.',
  }),
  Object.freeze({
    id: 'integrated_circuit',
    eraId: 'modern_information',
    name: 'Integrated Circuit & Silicon Wafers',
    category: 'science',
    cost: Object.freeze({ science: 1560, gold: 860, oil: 380, iron: 500 }),
    researchTicks: 970,
    prereqs: Object.freeze(['transistor', 'petrochemicals_plastics']),
    effects: Object.freeze({ scienceRateMult: 1.25, transitCapMult: 1.12 }),
    desc: 'Monolithic silicon dies pack thousands of transistors onto a single ultra-pure semiconductor wafer.',
  }),
  Object.freeze({
    id: 'optical_lithography',
    eraId: 'modern_information',
    name: 'Optical Lithography',
    category: 'industry',
    cost: Object.freeze({ science: 1640, gold: 920, iron: 540, oil: 400 }),
    researchTicks: 990,
    prereqs: Object.freeze(['integrated_circuit', 'scientific_method']),
    effects: Object.freeze({ scienceRateMult: 1.22, buildSpeedMult: 1.15 }),
    desc: 'Precision optical steppers project microscopic circuit patterns onto photoresist wafers, driving Moore’s Law.',
  }),
  Object.freeze({
    id: 'containerization',
    eraId: 'modern_information',
    name: 'Container Freight',
    category: 'transit',
    cost: Object.freeze({ science: 1480, iron: 680, oil: 440, gold: 760 }),
    researchTicks: 940,
    prereqs: Object.freeze(['bessemer_steel', 'assembly_line', 'internal_combustion']),
    effects: Object.freeze({ transitCapMult: 1.35, moveSpeedMult: 1.12 }),
    desc: 'Standardized intermodal steel containers link ships, trains, and trucks into one frictionless global supply chain.',
  }),
  Object.freeze({
    id: 'rocketry_satellites',
    eraId: 'modern_information',
    name: 'Orbital Rocketry & Satellites',
    category: 'transit',
    cost: Object.freeze({ science: 1620, iron: 640, oil: 580, gold: 920 }),
    researchTicks: 990,
    prereqs: Object.freeze(['commercial_aviation', 'aluminum_smelting', 'radio_vacuum_tubes']),
    effects: Object.freeze({ scienceRateMult: 1.18, moveSpeedMult: 1.12 }),
    desc: 'Multistage liquid-fuel rockets place communications, weather, and navigation satellites into Earth orbit.',
  }),
  Object.freeze({
    id: 'carbon_fiber_composites',
    eraId: 'modern_information',
    name: 'Carbon Fiber & Advanced Composites',
    category: 'industry',
    cost: Object.freeze({ science: 1680, oil: 560, iron: 580, gold: 940 }),
    researchTicks: 1000,
    prereqs: Object.freeze(['petrochemicals_plastics', 'aluminum_smelting', 'blast_furnace']),
    effects: Object.freeze({ buildSpeedMult: 1.16, armorBonus: 3, moveSpeedMult: 1.12 }),
    desc: 'Pyrolyzed carbon filaments in polymer matrices outperform steel at a fraction of the weight for aerospace and turbines.',
  }),
  Object.freeze({
    id: 'renewables_li_ion',
    eraId: 'modern_information',
    name: 'Solar PV, Wind & Lithium-Ion Storage',
    category: 'economy',
    cost: Object.freeze({ science: 1820, iron: 640, gold: 1020, compute: 240 }),
    researchTicks: 1020,
    prereqs: Object.freeze(['integrated_circuit', 'carbon_fiber_composites', 'electrification_grid']),
    effects: Object.freeze({ gatherSpeedMult: 1.2, buildSpeedMult: 1.14, popCapBonus: 24 }),
    desc: 'Silicon solar arrays, composite wind blades, and high-density lithium-ion batteries electrify clean grids and vehicles.',
  }),
  Object.freeze({
    id: 'biotech_crispr',
    eraId: 'modern_information',
    name: 'Genomics & Biotechnology (CRISPR)',
    category: 'civic',
    cost: Object.freeze({ science: 1880, food: 540, gold: 1080, compute: 280 }),
    researchTicks: 1030,
    prereqs: Object.freeze(['antibiotics_medicine', 'semiconductor_fab', 'haber_bosch_fertilizer']),
    effects: Object.freeze({ popCapBonus: 45, gatherSpeedMult: 1.18, scienceRateMult: 1.15 }),
    desc: 'DNA sequencing and precision gene editing unlock targeted medicine, resilient crops, and bio-manufacturing.',
  }),
  Object.freeze({
    id: 'global_trade_standards',
    eraId: 'modern_information',
    name: 'Global Trade & Digital Law',
    category: 'civic',
    cost: Object.freeze({ science: 1840, gold: 1120, compute: 260 }),
    researchTicks: 1020,
    prereqs: Object.freeze(['constitutional_law', 'public_education', 'internet_protocols', 'containerization']),
    effects: Object.freeze({ transitCapMult: 1.25, scienceRateMult: 1.2, popCapBonus: 28 }),
    desc: 'International technical standards, open scientific institutions, and digital governance coordinate planetary industry.',
  }),

  // Era 7: AI & Singularity Age
  Object.freeze({
    id: 'metamaterials_superconductors',
    eraId: 'ai_singularity',
    name: 'Superconductors & Lattices',
    category: 'industry',
    cost: Object.freeze({ science: 2750, compute: 800, iron: 980, gold: 1550 }),
    researchTicks: 1180,
    prereqs: Object.freeze(['carbon_fiber_composites', 'photolithography', 'transformer_neural_nets']),
    effects: Object.freeze({ buildSpeedMult: 1.22, armorBonus: 4, moveSpeedMult: 1.15 }),
    desc: 'AI-engineered crystal lattices deliver lossless power grids, maglev transit, and electromagnetic propulsion.',
  }),
  Object.freeze({
    id: 'orbital_infrastructure',
    eraId: 'ai_singularity',
    name: 'Reusable Orbital Spaceflight',
    category: 'transit',
    cost: Object.freeze({ science: 3050, compute: 980, iron: 1050, oil: 700, gold: 1850 }),
    researchTicks: 1260,
    prereqs: Object.freeze(['rocketry_satellites', 'carbon_fiber_composites', 'autonomous_robotics_fabs']),
    effects: Object.freeze({ transitCapMult: 1.4, moveSpeedMult: 1.2 }),
    desc: 'Reusable composite launch vehicles turn low Earth orbit into an active industrial and point-to-point cargo frontier.',
  }),
]);

/**
 * Lookup map of technology definitions keyed by tech id.
 * @type {Readonly<Record<string, (typeof CIV_TECHS)[number]>>}
 */
export const CIV_TECH_BY_ID = Object.freeze(
  Object.fromEntries(CIV_TECHS.map((tech) => [tech.id, tech]))
);

/**
 * Returns the civilization era definition at the given 0-based index, or null if out of range.
 * @param {number} idx - Zero-based era index (0..7).
 * @returns {(typeof CIV_ERAS)[number] | null}
 */
export function getCivEra(idOrIndex) {
  if (typeof idOrIndex === 'number') return getCivEraByIndex(idOrIndex);
  const i = eraIndexForId(idOrIndex);
  return i >= 0 ? CIV_ERAS[i] : null;
}

/** Era definition by index (0..7). */
export function getCivEraByIndex(idx) {
  if (!Number.isInteger(idx) || idx < 0 || idx >= CIV_ERAS.length) return null;
  return CIV_ERAS[idx];
}

/**
 * Returns all technology definitions belonging to the given era id.
 * @param {string} eraId - Era identifier (e.g. 'stone_age').
 * @returns {Array<(typeof CIV_TECHS)[number]>}
 */
export function getCivTechsForEra(eraId) {
  const canon = normalizeEraId(eraId);
  if (!canon) return [];
  return CIV_TECHS.filter((tech) => tech.eraId === canon);
}

/**
 * Determines whether a technology is currently eligible to be researched given
 * the player's already-unlocked technology IDs and current era index.
 * @param {string} techId - Technology identifier to check.
 * @param {Iterable<string>|Set<string>} unlockedTechIds - Collection of already unlocked tech IDs.
 * @param {number} currentEraIndex - Current 0-based era index of the civilization.
 * @returns {boolean}
 */
export function canResearchCivTech(techId, unlockedTechIds, currentEraIndex) {
  const tech = CIV_TECH_BY_ID[techId];
  if (!tech) return false;

  const era = getCivEra(tech.eraId);
  if (!era || typeof currentEraIndex !== 'number' || era.index > currentEraIndex) {
    return false;
  }

  const unlockedSet =
    unlockedTechIds instanceof Set ? unlockedTechIds : new Set(unlockedTechIds || []);

  if (unlockedSet.has(techId)) return false;

  for (const prereqId of tech.prereqs) {
    if (!unlockedSet.has(prereqId)) return false;
  }

  return true;
}

/**
 * Exact CIV_TECHS IDs driving Wave 28A cumulative civilization modifiers.
 */
export const TECH_MODIFIER_TIERS = Object.freeze({
  gather: Object.freeze(['irrigation_canals', 'crop_rotation']),
  trade: Object.freeze(['wheel_and_chariotry', 'coinage_markets', 'steam_engine']),
  military: Object.freeze(['iron_smelting', 'bessemer_steel', 'composite_armor']),
  science: Object.freeze([
    'pottery_kilns',
    'printing_press',
    'semiconductor_fab',
    'self_improving_agi',
  ]),
});

/**
 * Compute cumulative economy, trade, combat, and science multipliers from
 * `faction.unlockedTechs`:
 * - Gather (`irrigation_canals`, `crop_rotation`): +15% per unlocked tier
 * - Trade (`wheel_and_chariotry`, `coinage_markets`, `steam_engine`): +15% per unlocked tier
 * - Military (`iron_smelting`, `bessemer_steel`, `composite_armor`): +12% attack & armor mitigation per unlocked tier
 * - Science (`pottery_kilns`, `printing_press`, `semiconductor_fab`, `self_improving_agi`): +15% per unlocked tier
 *
 * @param {{ unlockedTechs?: Iterable<string>|Set<string> } | null | undefined} faction
 * @returns {{
 *   gatherRateMult: number,
 *   tradePayoutMult: number,
 *   militaryAttackMult: number,
 *   militaryArmorMult: number,
 *   scienceRateMult: number,
 *   unlockedCounts: { gather: number, trade: number, military: number, science: number }
 * }}
 */
export function getFactionTechModifiers(faction) {
  const raw = faction?.unlockedTechs;
  const unlocked = raw instanceof Set ? raw : new Set(Array.isArray(raw) ? raw : []);

  let gatherCount = 0;
  for (let i = 0; i < TECH_MODIFIER_TIERS.gather.length; i++) {
    if (unlocked.has(TECH_MODIFIER_TIERS.gather[i])) gatherCount++;
  }

  let tradeCount = 0;
  for (let i = 0; i < TECH_MODIFIER_TIERS.trade.length; i++) {
    if (unlocked.has(TECH_MODIFIER_TIERS.trade[i])) tradeCount++;
  }

  let militaryCount = 0;
  for (let i = 0; i < TECH_MODIFIER_TIERS.military.length; i++) {
    if (unlocked.has(TECH_MODIFIER_TIERS.military[i])) militaryCount++;
  }

  let scienceCount = 0;
  for (let i = 0; i < TECH_MODIFIER_TIERS.science.length; i++) {
    if (unlocked.has(TECH_MODIFIER_TIERS.science[i])) scienceCount++;
  }

  return {
    gatherRateMult: 1 + 0.15 * gatherCount,
    tradePayoutMult: 1 + 0.15 * tradeCount,
    militaryAttackMult: 1 + 0.12 * militaryCount,
    militaryArmorMult: 1 + 0.12 * militaryCount,
    scienceRateMult: 1 + 0.15 * scienceCount,
    unlockedCounts: {
      gather: gatherCount,
      trade: tradeCount,
      military: militaryCount,
      science: scienceCount,
    },
  };
}

// Canonical-table consistency guard (ids/indices must match js/config/progression/eraTable.js).
if (CIV_ERAS.length !== CANONICAL_ERAS.length || CIV_ERAS.some((e, i) => e.id !== CANONICAL_ERAS[i].id || e.index !== i)) {
  throw new Error('CIV_ERAS out of sync with CANONICAL_ERAS');
}
