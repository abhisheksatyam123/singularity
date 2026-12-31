/**
 * G6 sub-day timetable display units (OpenTTD timetable_mode days/ticks, simplified to days/hours).
 * Pure helpers: stored timetable values stay whole days; these only format and parse display text.
 * Gated by setting `timetableSubDay` (default off). When off, callers keep their legacy day text.
 */
import { getSetting } from '../../core/settings.js';

const HOURS_PER_DAY = 24;

/** True when the sub-day display setting is on (default false). */
export function timetableSubDayOn(state) {
  return !!getSetting(state, 'timetableSubDay');
}

/**
 * Format a day count as "Nd HHh" (whole hours, hours zero-padded to 2 digits).
 * subDay falsy returns the plain number text (legacy). Non-finite or negative input returns ''.
 */
export function ttFormatTime(days, subDay) {
  if (!subDay) return String(days);
  if (typeof days !== 'number' || !Number.isFinite(days) || days < 0) return '';
  const hours = Math.round(days * HOURS_PER_DAY);
  const d = Math.floor(hours / HOURS_PER_DAY);
  const h = hours % HOURS_PER_DAY;
  return `${d}d ${String(h).padStart(2, '0')}h`;
}

