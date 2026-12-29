export const MIN = 60_000;
const pad = (n: number) => String(n).padStart(2, '0');

export function parseNaive(s: string): number {
  const m = /^(\d+)-(\d+)-(\d+)T(\d+):(\d+)/.exec(s);
  if (!m) throw new Error('Unexpected time format');
  return Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!);
}

const london = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
export function londonNow(now = new Date()): number {
  const p: Record<string, number> = {};
  for (const x of london.formatToParts(now)) p[x.type] = +x.value;
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!);
}

export function hhmm(t: number): string {
  const d = new Date(t);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
/** TfL's date (yyyyMMdd) and time (HHmm) parameters. */
export function tflDateTime(t: number): { date: string; time: string } {
  const d = new Date(t);
  return { date: `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`, time: `${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}` };
}
