export const periods = { week: "Week", fortnight: "2 weeks", month: "Month", quarter: "Quarter" };
export type Period = keyof typeof periods;

const date = (d: string) => new Date(d + "T00:00:00Z");
const iso = (d: Date) => d.toISOString().slice(0, 10);
export function validDate(value: string) {
  return /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value) && Number.isFinite(date(value).valueOf()) && iso(date(value)) === value;
}
export function plus(d: string, n: number) {
  const x = date(d);
  x.setUTCDate(x.getUTCDate() + n);
  return iso(x);
}

export function bounds(anchor: string, period: Period, delta = 0) {
  const d = date(anchor);
  const y = d.getUTCFullYear(), m = d.getUTCMonth();
  const quarter = period === "quarter";
  const month = quarter || period === "month";
  const length = month ? (quarter ? 3 : 1) : period === "week" ? 7 : 14;
  const first = (quarter ? Math.floor(m / 3) * 3 : m) + delta * length;
  const start = month ? iso(new Date(Date.UTC(y, first, 1))) : plus(anchor, -(d.getUTCDay() + 6) % 7 + delta * length);
  const end = month ? iso(new Date(Date.UTC(y, first + length, 0))) : plus(start, length - 1);
  const fmt = new Intl.DateTimeFormat("en-GB", { day: month ? undefined : "numeric", month: period === "month" ? "long" : "short", year: "numeric", timeZone: "UTC" });
  return { start, end, title: fmt.formatRange(date(start), date(end)) };
}

/** The landing range is shared with navigation prefetch. Explicit links still win. */
export function defaultPeriod(editable: boolean): Period {
  return editable ? "week" : "month";
}
