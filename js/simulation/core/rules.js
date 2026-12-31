/**
 * Pure leaf module of simulation ruleset & mode-capability predicates.
 *
 * Centralizes mode/feature flag checks (Classic, City, Republic, Realistic Republic,
 * Tech-Driven Ages) so simulation modules query named capabilities
 * rather than duplicating raw `state.settings` flag checks.
 *
 * Import rule: ONLY imports from `./settings.js` and `../progression/researchState.js`.
 * ZERO circular dependencies, ZERO DOM access, never mutates `state`.
 */
import { getSetting } from './settings.js';

/**
 * True when Republic Mode (Workers & Resources style state economy) is enabled.
 * @param {object|null|undefined} state
 * @returns {boolean}
 */
export function hasRepublicMode(state) {
  return getSetting(state, 'republicMode') === true;
}

/**
 * True when civic service upkeep (`serviceUpkeep`) is enabled.
 * @param {object|null|undefined} state
 * @returns {boolean}
 */
export function hasServiceUpkeep(state) {
  return !!getSetting(state, 'serviceUpkeep');
}

/**
 * True when monthly city taxes (`cityTaxes`) are enabled.
 * @param {object|null|undefined} state
 * @returns {boolean}
 */
export function hasCityTaxes(state) {
  return !!getSetting(state, 'cityTaxes');
}

/**
 * True when happiness-driven town growth (`happinessGrowth`) is enabled.
 * @param {object|null|undefined} state
 * @returns {boolean}
 */
export function hasHappinessGrowth(state) {
  return !!getSetting(state, 'happinessGrowth');
}

/**
 * True when workforce staffing (`workforce`) is enabled.
 * @param {object|null|undefined} state
 * @returns {boolean}
 */
export function hasWorkforce(state) {
  return !!getSetting(state, 'workforce');
}

/**
 * True when citizen needs (`citizenNeeds`) are enabled.
 * @param {object|null|undefined} state
 * @returns {boolean}
 */
export function hasCitizenNeeds(state) {
  return !!getSetting(state, 'citizenNeeds');
}

/**
 * True when municipal solid waste & recycling management is enabled
 * (`republicMode` or `wasteManagement`).
 * @param {object|null|undefined} state
 * @returns {boolean}
 */
export function hasWasteNetwork(state) {
  if (!state) return false;
  return hasRepublicMode(state) || getSetting(state, 'wasteManagement') === true;
}

/**
 * True when the Republic state budget ledger (`stateBudget`) is enabled.
 * @param {object|null|undefined} state
 * @returns {boolean}
 */
export function hasStateBudget(state) {
  return !!getSetting(state, 'stateBudget');
}

