#!/usr/bin/env bun
/**
 * Standalone read-only cross-reference validator for `js/config/civ/`.
 *
 * Checks:
 *  - Duplicate/missing IDs across units, buildings, techs, weapons, and skills
 *  - `CIV_UNIT_BY_ID` / `CIV_BUILDING_BY_ID` / `CIV_TECH_BY_ID` / `CIV_ERA_BY_ID` map consistency
 *  - Asymmetric or mismatched `techReq` vs `techRequired` fields
 *  - Unit `trainBuilding` / `trainedAt` -> building IDs, building `trainable` / `trains` -> unit IDs
 *  - `techReq` / `techRequired` -> known tech IDs (separates campaign-only techs from truly missing IDs)
 *  - `eraId` -> `CIV_ERA_BY_ID`
 *
 * Usage:
 *   bun tools/checks/check-civ-config.js           # exits 1 on hard errors, 0 on warnings only
 *   bun tools/checks/check-civ-config.js --warn    # always exits 0
 *   bun tools/checks/check-civ-config.js --strict  # exits 1 on errors OR warnings
 */
import { CIV_UNIT_TYPES, CIV_BATTLE_LAB_UNITS, CIV_UNIT_BY_ID, CIV_BUILDINGS, CIV_BUILDING_BY_ID } from '../../js/config/civ/civUnits.js';
import { CIV_TECHS, CIV_TECH_BY_ID, CIV_ERAS, CIV_ERA_BY_ID } from '../../js/config/civ/civRtsEras.js';
import { campaignTechs, campaignTechById } from '../../js/config/civ/campaignResearch.js';
import { CIV_WEAPONS } from '../../js/config/civ/civWeapons.js';
import { CIV_SKILLS } from '../../js/config/civ/civSkills.js';

const args = new Set(process.argv.slice(2));
const warnOnly = args.has('--warn');
const strict = args.has('--strict');

const errors = [];
const warnings = [];
const campaignOnly = [];

function checkUniqueIds(label, list, byId = null, allowedExtraIds = null) {
  const seen = new Set();
  for (let i = 0; i < list.length; i++) {
    const entry = list[i];
    if (!entry || typeof entry.id !== 'string' || !entry.id) {
      errors.push(label + '[' + i + '] missing string id');
      continue;
    }
    if (seen.has(entry.id)) errors.push(label + ": duplicate id '" + entry.id + "'");
    seen.add(entry.id);
    if (byId && byId[entry.id] !== entry) {
      errors.push(label + "_BY_ID['" + entry.id + "'] does not match array entry");
    }
  }
  if (byId) {
    for (const k of Object.keys(byId)) {
      if (!seen.has(k) && !(allowedExtraIds && allowedExtraIds.has(k))) {
        warnings.push(label + "_BY_ID has extra key '" + k + "' not in array");
      }
    }
  }
  return seen;
}

const battleLabIds = new Set();
for (let i = 0; i < CIV_BATTLE_LAB_UNITS.length; i++) {
  const entry = CIV_BATTLE_LAB_UNITS[i];
  if (!entry || typeof entry.id !== 'string' || !entry.id) {
    errors.push('CIV_BATTLE_LAB_UNITS[' + i + '] missing string id');
    continue;
  }
  if (battleLabIds.has(entry.id)) errors.push("CIV_BATTLE_LAB_UNITS: duplicate id '" + entry.id + "'");
  battleLabIds.add(entry.id);
  if (entry.battleLabOnly !== true) {
    errors.push("CIV_BATTLE_LAB_UNITS['" + entry.id + "'] must set battleLabOnly: true");
  }
  if (CIV_UNIT_BY_ID[entry.id] !== entry) {
    errors.push("CIV_UNIT_BY_ID['" + entry.id + "'] does not match battle-lab entry");
  }
}

const unitIds = checkUniqueIds('CIV_UNIT_TYPES', CIV_UNIT_TYPES, CIV_UNIT_BY_ID, battleLabIds);
for (const id of battleLabIds) {
  if (unitIds.has(id)) errors.push("CIV_BATTLE_LAB_UNITS id '" + id + "' collides with CIV_UNIT_TYPES");
}
const bldgIds = checkUniqueIds('CIV_BUILDINGS', CIV_BUILDINGS, CIV_BUILDING_BY_ID);
const techIds = checkUniqueIds('CIV_TECHS', CIV_TECHS, CIV_TECH_BY_ID);
const eraIds = checkUniqueIds('CIV_ERAS', CIV_ERAS, CIV_ERA_BY_ID);
const weaponIds = checkUniqueIds('CIV_WEAPONS', CIV_WEAPONS);
const skillIds = checkUniqueIds('CIV_SKILLS', CIV_SKILLS);

function checkTechRef(kind, id, field, techId) {
  if (!techId) return;
  if (techIds.has(techId)) return;
  if (campaignTechById.has(techId)) {
    campaignOnly.push(kind + ':' + id + '.' + field + " -> '" + techId + "' (defined in campaignResearch.js only)");
    return;
  }
  errors.push(kind + ':' + id + '.' + field + " references unknown tech '" + techId + "'");
}

function checkEntityCommon(kind, list) {
  let asymmetricCount = 0;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e || typeof e.id !== 'string') continue;

    if (e.eraId !== undefined && e.eraId !== null && !eraIds.has(e.eraId)) {
      errors.push(kind + ':' + e.id + ".eraId references unknown era '" + e.eraId + "'");
    }

    const hasA = Object.prototype.hasOwnProperty.call(e, 'techReq') && e.techReq != null;
    const hasB = Object.prototype.hasOwnProperty.call(e, 'techRequired') && e.techRequired != null;
    if (hasA && hasB && e.techReq !== e.techRequired) {
      errors.push(kind + ':' + e.id + " mismatched techReq='" + e.techReq + "' vs techRequired='" + e.techRequired + "'");
    } else if (hasA !== hasB) {
      asymmetricCount++;
    }
    if (hasA) checkTechRef(kind, e.id, 'techReq', e.techReq);
    if (hasB && (!hasA || e.techReq !== e.techRequired)) {
      checkTechRef(kind, e.id, 'techRequired', e.techRequired);
    }

    if (kind === 'unit') {
      const tb = e.trainBuilding ?? e.trainedAt ?? null;
      if (tb && !bldgIds.has(tb)) {
        errors.push('unit:' + e.id + ".trainBuilding references unknown building '" + tb + "'");
      }
    } else if (kind === 'building') {
      const tr = e.trainable ?? e.trains ?? null;
      if (Array.isArray(tr)) {
        for (const uid of tr) {
          if (!unitIds.has(uid)) {
            errors.push('building:' + e.id + ".trainable references unknown unit '" + uid + "'");
          }
        }
      }
    }
  }
  if (asymmetricCount > 0) {
    warnings.push(kind + ': ' + asymmetricCount + ' entries define only one of techReq/techRequired');
  }
}

checkEntityCommon('unit', CIV_UNIT_TYPES);
checkEntityCommon('battle_lab_unit', CIV_BATTLE_LAB_UNITS);
checkEntityCommon('building', CIV_BUILDINGS);

for (const t of CIV_TECHS) {
  if (t.eraId && !eraIds.has(t.eraId)) {
    errors.push('tech:' + t.id + ".eraId references unknown era '" + t.eraId + "'");
  }
  if (Array.isArray(t.prereqs)) {
    for (const p of t.prereqs) {
      if (!techIds.has(p) && !campaignTechById.has(p)) {
        errors.push('tech:' + t.id + ".prereqs references unknown tech '" + p + "'");
      }
    }
  }
}

console.log(
  'check-civ-config: '
    + unitIds.size + ' units (' + battleLabIds.size + ' battle-lab), '
    + bldgIds.size + ' buildings, '
    + techIds.size + ' techs (' + campaignTechs.length + ' campaign), '
    + eraIds.size + ' eras, '
    + weaponIds.size + ' weapons, '
    + skillIds.size + ' skills',
);
for (const e of errors) console.log('  ERROR ' + e);
for (const w of warnings) console.log('  WARN  ' + w);
for (const c of campaignOnly) console.log('  INFO  ' + c);
console.log('summary: ' + errors.length + ' error(s), ' + warnings.length + ' warning(s), ' + campaignOnly.length + ' campaign-only ref(s)');

if (warnOnly) process.exit(0);
if (errors.length > 0 || (strict && warnings.length > 0)) process.exit(1);
process.exit(0);
