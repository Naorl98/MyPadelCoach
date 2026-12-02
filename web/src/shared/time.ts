// Game times are entered and shown in Israel time, whatever the device's own time zone is.
export const IL_TZ = 'Asia/Jerusalem';

function wallClock(utcMs: number): number {
  // the Israel wall-clock reading of an instant, expressed as if it were UTC
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: IL_TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
  return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute));
}

/** 'YYYY-MM-DDTHH:mm' read as Israel wall-clock time -> UTC ms. null if the text is not a valid date and time. */
export function israelToUtc(local: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const want = Date.UTC(y, mo - 1, d, h, mi);
  if (new Date(want).getUTCDate() !== d || h > 23 || mi > 59) return null;
  // the offset depends on the instant (daylight saving), so correct twice
  let utc = want - 2 * 3600_000;
  for (let i = 0; i < 2; i++) utc += want - wallClock(utc);
  return utc;
}

/** UTC ms -> 'YYYY-MM-DDTHH:mm' in Israel time (the value a datetime-local input takes). */
export function utcToIsrael(utcMs: number): string {
  return new Date(wallClock(utcMs)).toISOString().slice(0, 16);
}
