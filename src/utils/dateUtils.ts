/**
 * Returns YYYY-MM-DD in the user's local timezone (e.g. WIB UTC+7)
 * rather than UTC, preventing off-by-one dates between 00:00 and 07:00 WIB.
 */
export function getLocalTodayIso(reference: Date = new Date()): string {
  const y = reference.getFullYear();
  const m = String(reference.getMonth() + 1).padStart(2, '0');
  const d = String(reference.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addLocalDaysIso(days: number, reference: Date = new Date()): string {
  const target = new Date(reference.getFullYear(), reference.getMonth(), reference.getDate() + days);
  return getLocalTodayIso(target);
}
