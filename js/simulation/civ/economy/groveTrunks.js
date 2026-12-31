/**
 * Deterministic trunk-count and young-grove hash helpers shared by simulation and terrain painters.
 */
export function groveHash(seed, salt) {
  let h = (Math.imul((seed ^ salt) | 0, 0x27d4eb2d) ^ (salt << 7)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

export function youngGrove(seed, shore) {
  return !shore && groveHash(seed, 1923) < 0.3;
}

// The simulation and both paint paths must agree on the original layout.
export function groveTrunkCount(species, groveSeed, shore) {
  if (youngGrove(groveSeed, shore)) return 1;
  const d = groveHash(groveSeed, 1920);
  const [one, two] = species === 'pine' ? [0.65, 0.97] : [0.45, 0.92];
  return d < one ? 1 : d < two ? 2 : 3;
}
