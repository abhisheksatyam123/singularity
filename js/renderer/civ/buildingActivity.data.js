/**
 * Where a busy building shows its work. Data only: the artist adds points, buildingActivity.js draws them.
 *
 * Key: the building picture, as in assets/sprites/buildings/manifest.json without that folder. x, y: pixels of that
 * PNG, from its top left corner. A picture without an entry gets smoke above the roof and a worker in front.
 * The list below is written by tools/sprites/building-activity-points.mjs from the point files; do not edit it by hand.
 *   { fx: 'smoke',   x, y }              puffs rising from a chimney or vent
 *   { fx: 'fire',    x, y }              flickering flame on a hearth, kiln or forge
 *   { fx: 'window',  x, y, w, h }        flickering light in an opening (w, h in PNG pixels)
 *   { fx: 'wheel',   x, y }              turning spoked wheel, centred there
 *   { fx: 'worker',  x, y, dir, pose }   person at work, feet there; dir 0..7 clockwise from north, pose 'build' | 'forage' | 'chop'
 *   { fx: 'animals', x, y }              the owned and breeding animals, feet there (animal pen)
 */
export const BUILDING_ACTIVITY = {
  'ai/animal_pen.png': [
    { fx: 'animals', x: 144, y: 210 },
  ],
  'ai/archery_range.png': [
    { fx: 'window', x: 138, y: 126, w: 18, h: 30 },
    { fx: 'worker', x: 81, y: 192, dir: 1, pose: 'build' },
  ],
  'ai/arcology.png': [
    { fx: 'fire', x: 216, y: 57 },
    { fx: 'window', x: 153, y: 327, w: 9, h: 9 },
    { fx: 'window', x: 201, y: 285, w: 9, h: 9 },
    { fx: 'worker', x: 147, y: 372, dir: 1, pose: 'build' },
  ],
  'ai/armory_workshop.png': [
    { fx: 'window', x: 135, y: 120, w: 21, h: 36 },
    { fx: 'window', x: 201, y: 105, w: 21, h: 36 },
    { fx: 'worker', x: 86, y: 177, dir: 1, pose: 'build' },
  ],
  'ai/barracks.png': [
    { fx: 'window', x: 138, y: 108, w: 27, h: 27 },
    { fx: 'window', x: 186, y: 132, w: 27, h: 27 },
    { fx: 'worker', x: 89, y: 231, dir: 1, pose: 'build' },
  ],
  'ai/bronze_smithy.png': [
    { fx: 'smoke', x: 96, y: 48 },
    { fx: 'fire', x: 132, y: 180 },
    { fx: 'fire', x: 117, y: 204 },
    { fx: 'worker', x: 173, y: 195, dir: 1, pose: 'build' },
  ],
  'ai/castle.png': [
    { fx: 'window', x: 216, y: 300, w: 27, h: 27 },
    { fx: 'window', x: 294, y: 276, w: 27, h: 27 },
    { fx: 'worker', x: 206, y: 429, dir: 1, pose: 'build' },
  ],
  'ai/civic_center.png': [
    { fx: 'window', x: 183, y: 264, w: 21, h: 24 },
    { fx: 'window', x: 153, y: 249, w: 21, h: 24 },
    { fx: 'worker', x: 126, y: 366, dir: 1, pose: 'build' },
  ],
  'ai/drone_hangar.png': [
    { fx: 'smoke', x: 222, y: 186 },
    { fx: 'fire', x: 294, y: 168 },
    { fx: 'window', x: 285, y: 231, w: 9, h: 9 },
    { fx: 'window', x: 303, y: 231, w: 9, h: 9 },
    { fx: 'worker', x: 216, y: 306, dir: 1, pose: 'build' },
  ],
  'ai/gatehouse.png': [
    { fx: 'window', x: 36, y: 174, w: 9, h: 36 },
    { fx: 'window', x: 57, y: 180, w: 9, h: 36 },
    { fx: 'worker', x: 89, y: 276, dir: 1, pose: 'build' },
  ],
  'ai/granary.png': [
    { fx: 'worker', x: 78, y: 201, dir: 1, pose: 'build' },
  ],
  'ai/lumber_camp.png': [
    { fx: 'smoke', x: 186, y: 24 },
    { fx: 'window', x: 144, y: 108, w: 18, h: 30 },
    { fx: 'worker', x: 84, y: 174, dir: 1, pose: 'build' },
  ],
  'ai/market.png': [
    { fx: 'window', x: 192, y: 108, w: 18, h: 30 },
    { fx: 'worker', x: 138, y: 174, dir: 1, pose: 'build' },
  ],
  'ai/mud_hut.png': [
    { fx: 'window', x: 102, y: 87, w: 21, h: 30 },
    { fx: 'window', x: 129, y: 66, w: 21, h: 39 },
    { fx: 'worker', x: 36, y: 150, dir: 1, pose: 'build' },
  ],
  'ai/mudbrick_wall.png': [
    { fx: 'window', x: 45, y: 147, w: 9, h: 6 },
    { fx: 'window', x: 123, y: 141, w: 9, h: 6 },
  ],
  'ai/singularity_core_site.png': [
    { fx: 'smoke', x: 402, y: 198 },
    { fx: 'fire', x: 288, y: 48 },
    { fx: 'window', x: 111, y: 327, w: 9, h: 9 },
    { fx: 'window', x: 93, y: 327, w: 9, h: 9 },
    { fx: 'worker', x: 93, y: 339, dir: 1, pose: 'build' },
  ],
  'ai/stone_wall.png': [
    { fx: 'window', x: 39, y: 132, w: 24, h: 6 },
  ],
  'ai/storage_depot.png': [
    { fx: 'window', x: 186, y: 117, w: 21, h: 30 },
    { fx: 'worker', x: 104, y: 177, dir: 1, pose: 'build' },
  ],
  'ai/storage_pit.png': [
    { fx: 'window', x: 102, y: 159, w: 21, h: 9 },
    { fx: 'worker', x: 120, y: 234, dir: 1, pose: 'build' },
  ],
  'ai/wall_gate.png': [
  ],
  'ai/wall_gate_y.png': [
  ],
  'ai/watch_tower.png': [
    { fx: 'window', x: 126, y: 288, w: 24, h: 12 },
    { fx: 'worker', x: 68, y: 348, dir: 1, pose: 'build' },
  ],
  'ai/watchtower.png': [
    { fx: 'window', x: 72, y: 132, w: 39, h: 21 },
    { fx: 'worker', x: 69, y: 354, dir: 1, pose: 'build' },
  ],
  'bronze/chariot_stable.png': [
    { fx: 'fire', x: 138, y: 168 },
    { fx: 'worker', x: 225, y: 207, dir: 1, pose: 'build' },
  ],
  'bronze/civic_center.png': [
    { fx: 'smoke', x: 128, y: 44 },
    { fx: 'window', x: 131, y: 62, w: 18, h: 20 },
    { fx: 'window', x: 189, y: 180, w: 20, h: 20 },
    { fx: 'worker', x: 100, y: 228, dir: 1, pose: 'build' },
  ],
  'bronze/foundry.png': [
    { fx: 'smoke', x: 152, y: 13 },
    { fx: 'fire', x: 126, y: 180 },
    { fx: 'worker', x: 85, y: 218, dir: 1, pose: 'build' },
  ],
  'bronze/gatehouse.png': [
    { fx: 'fire', x: 96, y: 147 },
    { fx: 'window', x: 69, y: 123, w: 9, h: 9 },
    { fx: 'worker', x: 90, y: 162, dir: 1, pose: 'build' },
  ],
  'bronze/market.png': [
    { fx: 'fire', x: 117, y: 228 },
    { fx: 'worker', x: 87, y: 144, dir: 1, pose: 'build' },
  ],
  'bronze/pottery_kiln.png': [
    { fx: 'smoke', x: 81, y: 128 },
    { fx: 'fire', x: 88, y: 206 },
    { fx: 'fire', x: 174, y: 210 },
    { fx: 'worker', x: 130, y: 238, dir: 7, pose: 'build' },
  ],
  'bronze/quarry_camp.png': [
    { fx: 'fire', x: 93, y: 138 },
    { fx: 'wheel', x: 237, y: 63 },
    { fx: 'worker', x: 69, y: 180, dir: 1, pose: 'build' },
  ],
  'bronze/research_hall.png': [
    { fx: 'smoke', x: 189, y: 105 },
    { fx: 'fire', x: 189, y: 123 },
    { fx: 'window', x: 183, y: 132, w: 9, h: 9 },
    { fx: 'window', x: 228, y: 111, w: 9, h: 9 },
    { fx: 'worker', x: 96, y: 183, dir: 1, pose: 'build' },
  ],
  'bronze/shipyard.png': [
    { fx: 'fire', x: 228, y: 156 },
    { fx: 'wheel', x: 297, y: 75 },
    { fx: 'worker', x: 114, y: 156, dir: 1, pose: 'build' },
  ],
  'bronze/storage_depot.png': [
    { fx: 'wheel', x: 98, y: 220 },
    { fx: 'window', x: 49, y: 151, w: 18, h: 15 },
    { fx: 'window', x: 97, y: 174, w: 14, h: 12 },
    { fx: 'worker', x: 135, y: 229, dir: 1, pose: 'forage' },
  ],
  'bronze/timber_house.png': [
    { fx: 'smoke', x: 132, y: 93 },
    { fx: 'window', x: 168, y: 153, w: 9, h: 9 },
    { fx: 'worker', x: 90, y: 168, dir: 1, pose: 'build' },
  ],
  'bronze/training_ground.png': [
    { fx: 'fire', x: 248, y: 188 },
    { fx: 'worker', x: 85, y: 245, dir: 1, pose: 'build' },
  ],
  'bronze/watchtower.png': [
    { fx: 'fire', x: 60, y: 111 },
    { fx: 'window', x: 84, y: 183, w: 9, h: 9 },
    { fx: 'worker', x: 30, y: 234, dir: 1, pose: 'build' },
  ],
  'bronze/wonder_colossus.png': [
    { fx: 'fire', x: 279, y: 42 },
    { fx: 'worker', x: 159, y: 378, dir: 1, pose: 'build' },
  ],
  'bronze/wonder_pyramids.png': [
    { fx: 'fire', x: 231, y: 408 },
    { fx: 'worker', x: 237, y: 411, dir: 1, pose: 'build' },
  ],
  'gunpowder/archery_range.png': [
    { fx: 'fire', x: 138, y: 222 },
    { fx: 'window', x: 117, y: 186, w: 21, h: 15 },
    { fx: 'window', x: 132, y: 180, w: 21, h: 12 },
    { fx: 'worker', x: 32, y: 222, dir: 1, pose: 'build' },
  ],
  'gunpowder/barracks.png': [
    { fx: 'fire', x: 108, y: 219 },
    { fx: 'fire', x: 258, y: 210 },
    { fx: 'window', x: 99, y: 174, w: 15, h: 12 },
    { fx: 'window', x: 108, y: 108, w: 27, h: 27 },
    { fx: 'worker', x: 108, y: 234, dir: 1, pose: 'build' },
  ],
  'gunpowder/castle.png': [
    { fx: 'fire', x: 198, y: 441 },
    { fx: 'fire', x: 384, y: 447 },
    { fx: 'worker', x: 264, y: 450, dir: 1, pose: 'build' },
  ],
  'gunpowder/civic_center.png': [
    { fx: 'smoke', x: 135, y: 186 },
    { fx: 'smoke', x: 297, y: 186 },
    { fx: 'fire', x: 174, y: 348 },
    { fx: 'fire', x: 282, y: 348 },
    { fx: 'window', x: 90, y: 213, w: 15, h: 30 },
    { fx: 'window', x: 126, y: 219, w: 15, h: 18 },
    { fx: 'worker', x: 150, y: 375, dir: 1, pose: 'build' },
  ],
  'gunpowder/gatehouse.png': [
    { fx: 'fire', x: 69, y: 90 },
    { fx: 'fire', x: 177, y: 90 },
    { fx: 'worker', x: 120, y: 234, dir: 1, pose: 'build' },
  ],
  'gunpowder/market.png': [
    { fx: 'fire', x: 146, y: 177 },
    { fx: 'fire', x: 192, y: 237 },
    { fx: 'worker', x: 137, y: 228, dir: 1, pose: 'build' },
  ],
  'gunpowder/mud_hut.png': [
    { fx: 'smoke', x: 120, y: 36 },
    { fx: 'window', x: 99, y: 126, w: 21, h: 3 },
    { fx: 'window', x: 69, y: 90, w: 15, h: 21 },
    { fx: 'worker', x: 53, y: 156, dir: 1, pose: 'build' },
  ],
  'gunpowder/mudbrick_wall.png': [
  ],
  'gunpowder/stone_wall.png': [
  ],
  'gunpowder/storage_pit.png': [
    { fx: 'worker', x: 120, y: 234, dir: 1, pose: 'build' },
  ],
  'gunpowder/wall_gate.png': [
  ],
  'gunpowder/watch_tower.png': [
    { fx: 'fire', x: 84, y: 171 },
    { fx: 'worker', x: 68, y: 315, dir: 1, pose: 'build' },
  ],
  'gunpowder/watchtower.png': [
    { fx: 'fire', x: 69, y: 153 },
    { fx: 'fire', x: 72, y: 234 },
    { fx: 'worker', x: 84, y: 312, dir: 1, pose: 'build' },
  ],
  'gunpowder/wonder_versailles.png': [
    { fx: 'smoke', x: 291, y: 102 },
    { fx: 'fire', x: 246, y: 405 },
    { fx: 'window', x: 225, y: 237, w: 9, h: 9 },
    { fx: 'window', x: 273, y: 219, w: 9, h: 9 },
    { fx: 'worker', x: 234, y: 288, dir: 1, pose: 'build' },
  ],
  'industrial/animal_pen.png': [
    { fx: 'animals', x: 144, y: 210 },
  ],
  'industrial/armory_workshop.png': [
    { fx: 'smoke', x: 72, y: 84 },
    { fx: 'window', x: 72, y: 123, w: 33, h: 45 },
    { fx: 'window', x: 111, y: 144, w: 33, h: 45 },
    { fx: 'worker', x: 120, y: 234, dir: 1, pose: 'build' },
  ],
  'industrial/barracks.png': [
    { fx: 'smoke', x: 132, y: 90 },
    { fx: 'smoke', x: 228, y: 96 },
    { fx: 'window', x: 66, y: 156, w: 15, h: 27 },
    { fx: 'window', x: 66, y: 126, w: 15, h: 27 },
    { fx: 'worker', x: 114, y: 222, dir: 1, pose: 'build' },
  ],
  'industrial/brick_apartment.png': [
    { fx: 'smoke', x: 174, y: 36 },
    { fx: 'fire', x: 192, y: 135 },
    { fx: 'window', x: 165, y: 177, w: 9, h: 9 },
    { fx: 'window', x: 183, y: 153, w: 9, h: 9 },
    { fx: 'worker', x: 174, y: 186, dir: 1, pose: 'build' },
  ],
  'industrial/bronze_smithy.png': [
    { fx: 'smoke', x: 87, y: 84 },
    { fx: 'smoke', x: 207, y: 96 },
    { fx: 'fire', x: 104, y: 222 },
    { fx: 'fire', x: 170, y: 252 },
    { fx: 'worker', x: 120, y: 234, dir: 1, pose: 'build' },
  ],
  'industrial/civic_center.png': [
    { fx: 'smoke', x: 84, y: 84 },
    { fx: 'fire', x: 168, y: 345 },
    { fx: 'fire', x: 288, y: 345 },
    { fx: 'window', x: 153, y: 189, w: 21, h: 21 },
    { fx: 'window', x: 189, y: 189, w: 21, h: 21 },
    { fx: 'worker', x: 137, y: 366, dir: 1, pose: 'build' },
  ],
  'industrial/granary.png': [
    { fx: 'smoke', x: 201, y: 42 },
    { fx: 'worker', x: 120, y: 234, dir: 1, pose: 'build' },
  ],
  'industrial/lumber_camp.png': [
    { fx: 'smoke', x: 84, y: 84 },
    { fx: 'window', x: 132, y: 183, w: 15, h: 12 },
    { fx: 'window', x: 153, y: 174, w: 15, h: 9 },
    { fx: 'worker', x: 47, y: 210, dir: 1, pose: 'build' },
  ],
  'industrial/mud_hut.png': [
    { fx: 'smoke', x: 75, y: 42 },
    { fx: 'smoke', x: 111, y: 42 },
    { fx: 'fire', x: 144, y: 126 },
    { fx: 'window', x: 69, y: 90, w: 15, h: 21 },
    { fx: 'window', x: 51, y: 84, w: 15, h: 21 },
    { fx: 'worker', x: 53, y: 156, dir: 1, pose: 'build' },
  ],
  'industrial/siege_tank_factory.png': [
    { fx: 'smoke', x: 276, y: 24 },
    { fx: 'fire', x: 132, y: 285 },
    { fx: 'window', x: 234, y: 264, w: 9, h: 9 },
    { fx: 'window', x: 282, y: 240, w: 9, h: 9 },
    { fx: 'worker', x: 105, y: 363, dir: 1, pose: 'build' },
  ],
  'industrial/storage_depot.png': [
    { fx: 'window', x: 141, y: 162, w: 21, h: 15 },
    { fx: 'window', x: 141, y: 192, w: 21, h: 15 },
    { fx: 'worker', x: 120, y: 234, dir: 1, pose: 'build' },
  ],
  'iron/animal_pen.png': [
    { fx: 'animals', x: 144, y: 210 },
  ],
  'iron/archery_range.png': [
    { fx: 'worker', x: 32, y: 222, dir: 1, pose: 'build' },
  ],
  'iron/armory_workshop.png': [
    { fx: 'smoke', x: 186, y: 102 },
    { fx: 'fire', x: 122, y: 225 },
    { fx: 'worker', x: 72, y: 216, dir: 1, pose: 'build' },
  ],
  'iron/barracks.png': [
    { fx: 'smoke', x: 201, y: 105 },
    { fx: 'window', x: 90, y: 180, w: 33, h: 27 },
    { fx: 'window', x: 171, y: 174, w: 18, h: 15 },
    { fx: 'worker', x: 104, y: 234, dir: 1, pose: 'build' },
  ],
  'iron/bronze_smithy.png': [
    { fx: 'fire', x: 102, y: 156 },
    { fx: 'fire', x: 87, y: 228 },
    { fx: 'worker', x: 143, y: 213, dir: 1, pose: 'build' },
  ],
  'iron/civic_center.png': [
    { fx: 'fire', x: 162, y: 369 },
    { fx: 'fire', x: 270, y: 369 },
    { fx: 'window', x: 186, y: 300, w: 15, h: 36 },
    { fx: 'window', x: 129, y: 270, w: 15, h: 39 },
    { fx: 'worker', x: 143, y: 372, dir: 1, pose: 'build' },
  ],
  'iron/granary.png': [
    { fx: 'worker', x: 78, y: 210, dir: 1, pose: 'build' },
  ],
  'iron/lumber_camp.png': [
    { fx: 'worker', x: 120, y: 234, dir: 1, pose: 'build' },
  ],
  'iron/monastery.png': [
    { fx: 'smoke', x: 78, y: 336 },
    { fx: 'fire', x: 126, y: 342 },
    { fx: 'window', x: 225, y: 279, w: 9, h: 9 },
    { fx: 'window', x: 246, y: 279, w: 9, h: 9 },
    { fx: 'worker', x: 132, y: 300, dir: 1, pose: 'build' },
  ],
  'iron/mud_hut.png': [
    { fx: 'smoke', x: 114, y: 66 },
    { fx: 'window', x: 99, y: 108, w: 18, h: 12 },
    { fx: 'window', x: 48, y: 93, w: 12, h: 24 },
    { fx: 'worker', x: 50, y: 156, dir: 1, pose: 'build' },
  ],
  'iron/siege_workshop.png': [
    { fx: 'smoke', x: 252, y: 156 },
    { fx: 'fire', x: 204, y: 315 },
    { fx: 'wheel', x: 129, y: 201 },
    { fx: 'worker', x: 276, y: 306, dir: 1, pose: 'build' },
  ],
  'iron/storage_depot.png': [
    { fx: 'window', x: 144, y: 177, w: 15, h: 9 },
    { fx: 'window', x: 168, y: 165, w: 15, h: 9 },
    { fx: 'worker', x: 120, y: 234, dir: 1, pose: 'build' },
  ],
  'iron/wonder_colosseum.png': [
    { fx: 'fire', x: 228, y: 372 },
    { fx: 'window', x: 177, y: 357, w: 9, h: 9 },
    { fx: 'window', x: 297, y: 351, w: 9, h: 9 },
    { fx: 'worker', x: 228, y: 384, dir: 1, pose: 'build' },
  ],
  'iron/wonder_terracotta_army.png': [
    { fx: 'worker', x: 237, y: 324, dir: 1, pose: 'build' },
  ],
  'medieval/barracks.png': [
    { fx: 'smoke', x: 128, y: 84 },
    { fx: 'window', x: 49, y: 152, w: 21, h: 20 },
    { fx: 'worker', x: 95, y: 236, dir: 1, pose: 'build' },
  ],
  'medieval/civic_center.png': [
    { fx: 'smoke', x: 128, y: 86 },
    { fx: 'window', x: 162, y: 185, w: 26, h: 26 },
    { fx: 'window', x: 46, y: 175, w: 22, h: 13 },
    { fx: 'worker', x: 85, y: 236, dir: 1, pose: 'build' },
  ],
  'medieval/granary.png': [
    { fx: 'window', x: 74, y: 168, w: 22, h: 24 },
    { fx: 'window', x: 156, y: 168, w: 32, h: 40 },
    { fx: 'worker', x: 128, y: 238, dir: 1, pose: 'forage' },
  ],
  'medieval/storage_depot.png': [
    { fx: 'window', x: 51, y: 159, w: 18, h: 20 },
    { fx: 'window', x: 162, y: 174, w: 26, h: 30 },
    { fx: 'worker', x: 140, y: 234, dir: 1, pose: 'forage' },
  ],
  'medieval/storage_pit.png': [
    { fx: 'window', x: 61, y: 166, w: 17, h: 17 },
    { fx: 'window', x: 164, y: 176, w: 24, h: 30 },
    { fx: 'worker', x: 150, y: 241, dir: 7, pose: 'forage' },
  ],
  'modern/air_defense_turret.png': [
    { fx: 'smoke', x: 132, y: 90 },
    { fx: 'fire', x: 144, y: 120 },
    { fx: 'window', x: 102, y: 129, w: 9, h: 9 },
    { fx: 'worker', x: 57, y: 144, dir: 1, pose: 'build' },
  ],
  'modern/animal_pen.png': [
    { fx: 'animals', x: 144, y: 210 },
  ],
  'modern/archery_range.png': [
    { fx: 'window', x: 138, y: 126, w: 18, h: 30 },
    { fx: 'worker', x: 81, y: 192, dir: 1, pose: 'build' },
  ],
  'modern/armory_workshop.png': [
    { fx: 'smoke', x: 180, y: 33 },
    { fx: 'window', x: 135, y: 120, w: 21, h: 36 },
    { fx: 'window', x: 171, y: 120, w: 21, h: 36 },
    { fx: 'worker', x: 86, y: 177, dir: 1, pose: 'build' },
  ],
  'modern/barracks.png': [
    { fx: 'window', x: 195, y: 165, w: 21, h: 21 },
    { fx: 'window', x: 219, y: 177, w: 21, h: 21 },
    { fx: 'worker', x: 89, y: 225, dir: 1, pose: 'build' },
  ],
  'modern/bronze_smithy.png': [
    { fx: 'smoke', x: 84, y: 39 },
    { fx: 'smoke', x: 228, y: 33 },
    { fx: 'fire', x: 131, y: 168 },
    { fx: 'fire', x: 120, y: 195 },
    { fx: 'window', x: 174, y: 123, w: 18, h: 30 },
    { fx: 'worker', x: 189, y: 183, dir: 1, pose: 'build' },
  ],
  'modern/castle.png': [
    { fx: 'window', x: 216, y: 324, w: 27, h: 27 },
    { fx: 'window', x: 252, y: 342, w: 27, h: 27 },
    { fx: 'worker', x: 248, y: 558, dir: 1, pose: 'build' },
  ],
  'modern/civic_center.png': [
    { fx: 'smoke', x: 101, y: 135 },
    { fx: 'window', x: 183, y: 264, w: 24, h: 24 },
    { fx: 'window', x: 150, y: 246, w: 24, h: 24 },
    { fx: 'worker', x: 126, y: 366, dir: 1, pose: 'build' },
  ],
  'modern/gatehouse.png': [
    { fx: 'window', x: 39, y: 168, w: 12, h: 27 },
    { fx: 'window', x: 63, y: 174, w: 12, h: 27 },
    { fx: 'worker', x: 84, y: 276, dir: 1, pose: 'build' },
  ],
  'modern/granary.png': [
    { fx: 'window', x: 72, y: 120, w: 9, h: 18 },
    { fx: 'worker', x: 78, y: 201, dir: 1, pose: 'build' },
  ],
  'modern/lumber_camp.png': [
    { fx: 'smoke', x: 174, y: 45 },
    { fx: 'window', x: 144, y: 108, w: 18, h: 30 },
    { fx: 'worker', x: 84, y: 174, dir: 1, pose: 'build' },
  ],
  'modern/market.png': [
    { fx: 'window', x: 192, y: 108, w: 18, h: 30 },
    { fx: 'worker', x: 138, y: 174, dir: 1, pose: 'build' },
  ],
  'modern/military_airfield.png': [
    { fx: 'fire', x: 300, y: 33 },
    { fx: 'window', x: 285, y: 93, w: 9, h: 9 },
    { fx: 'window', x: 309, y: 93, w: 9, h: 9 },
    { fx: 'worker', x: 213, y: 210, dir: 1, pose: 'build' },
  ],
  'modern/missile_silo.png': [
    { fx: 'smoke', x: 177, y: 216 },
    { fx: 'fire', x: 108, y: 147 },
    { fx: 'window', x: 147, y: 279, w: 9, h: 9 },
    { fx: 'worker', x: 81, y: 294, dir: 1, pose: 'build' },
  ],
  'modern/mud_hut.png': [
    { fx: 'smoke', x: 59, y: 24 },
    { fx: 'window', x: 102, y: 99, w: 21, h: 21 },
    { fx: 'window', x: 129, y: 78, w: 21, h: 27 },
    { fx: 'worker', x: 36, y: 150, dir: 1, pose: 'build' },
  ],
  'modern/mudbrick_wall.png': [
    { fx: 'window', x: 60, y: 141, w: 21, h: 18 },
    { fx: 'window', x: 114, y: 141, w: 21, h: 18 },
  ],
  'modern/stone_wall.png': [
    { fx: 'window', x: 36, y: 132, w: 15, h: 6 },
    { fx: 'window', x: 120, y: 126, w: 15, h: 6 },
  ],
  'modern/storage_depot.png': [
    { fx: 'window', x: 186, y: 117, w: 21, h: 30 },
    { fx: 'worker', x: 104, y: 177, dir: 1, pose: 'build' },
  ],
  'modern/storage_pit.png': [
    { fx: 'window', x: 105, y: 159, w: 18, h: 9 },
    { fx: 'worker', x: 120, y: 234, dir: 1, pose: 'build' },
  ],
  'modern/wall_gate.png': [
  ],
  'modern/wall_gate_y.png': [
  ],
  'modern/watch_tower.png': [
    { fx: 'window', x: 126, y: 285, w: 21, h: 15 },
    { fx: 'window', x: 153, y: 270, w: 18, h: 15 },
    { fx: 'worker', x: 68, y: 348, dir: 1, pose: 'build' },
  ],
  'modern/watchtower.png': [
    { fx: 'window', x: 57, y: 147, w: 33, h: 27 },
    { fx: 'window', x: 114, y: 144, w: 27, h: 24 },
    { fx: 'worker', x: 65, y: 345, dir: 1, pose: 'build' },
  ],
  'modern/wonder_supercollider.png': [
    { fx: 'smoke', x: 378, y: 174 },
    { fx: 'fire', x: 288, y: 261 },
    { fx: 'window', x: 153, y: 237, w: 9, h: 9 },
    { fx: 'window', x: 129, y: 237, w: 9, h: 9 },
    { fx: 'worker', x: 87, y: 237, dir: 1, pose: 'build' },
  ],
  'stone/animal_pen.png': [
    { fx: 'animals', x: 130, y: 172 },
    { fx: 'worker', x: 85, y: 228, dir: 1, pose: 'forage' },
  ],
  'stone/barracks_v2.png': [
    { fx: 'worker', x: 300, y: 230, dir: 1, pose: 'build' },
  ],
  'stone/civic_center_v2.png': [
    { fx: 'smoke', x: 295, y: 38 },
    { fx: 'window', x: 184, y: 158, w: 42, h: 68 },
    { fx: 'fire', x: 296, y: 302 },
    { fx: 'worker', x: 130, y: 288, dir: 1, pose: 'build' },
  ],
  'stone/earth_pit.png': [
    { fx: 'window', x: 118, y: 194, w: 60, h: 56 },
    { fx: 'worker', x: 185, y: 306, dir: 7, pose: 'forage' },
  ],
  'stone/granary.png': [
    { fx: 'window', x: 110, y: 154, w: 28, h: 22 },
    { fx: 'worker', x: 162, y: 222, dir: 7, pose: 'forage' },
  ],
  'stone/reed_granary.png': [
    { fx: 'window', x: 150, y: 192, w: 46, h: 42 },
    { fx: 'worker', x: 250, y: 296, dir: 0, pose: 'forage' },
  ],
  'stone/storage_pit.png': [
    { fx: 'window', x: 72, y: 148, w: 72, h: 34 },
    { fx: 'worker', x: 34, y: 212, dir: 1, pose: 'forage' },
  ],
};
