/**
 * The last age a match may reach. New matches store it (campaign: `history10k.lastEra`, local and skirmish matches:
 * `civRts.lastEra`); games without it (older saves, Battle Lab, mass war) go through all ages. Pure.
 */
import { campaignMatch } from './campaignMatch.js';

/** Era index of the last age of this match, Infinity without a limit. */
export function lastEraIndex(state) {
  const last = campaignMatch(state) ? state.history10k.lastEra : state?.civRts?.lastEra;
  return Number.isInteger(last) ? last : Infinity;
}

/** True when this match ends before the last age: then conquest is the only victory. */
export function hasAgeCap(state) {
  return lastEraIndex(state) !== Infinity;
}
