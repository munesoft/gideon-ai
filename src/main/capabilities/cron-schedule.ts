/** Five-field cron: minute, hour, day of month, month, day of week (0 or 7 is Sunday). Supports *, lists, ranges, and steps. */
const fields = [
  { name: "minute", min: 0, max: 59 }, { name: "hour", min: 0, max: 23 }, { name: "day of month", min: 1, max: 31 },
  { name: "month", min: 1, max: 12 }, { name: "day of week", min: 0, max: 7 },
] as const;
const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export type CronSchedule = { matches(date: Date): boolean };

export function parseCron(expression: string, timezone: string): CronSchedule {
  const parts = expression.trim().split(/\s+/);
  if (parts.length !== 5) throw new Error("A schedule needs five cron fields: minute, hour, day of month, month, and day of week.");
  const [minutes, hours, days, months, weekdaySet] = fields.map((field, index) => parseField(parts[index]!, field)) as [Set<number>, Set<number>, Set<number>, Set<number>, Set<number>];
  if (weekdaySet.has(7)) weekdaySet.add(0);
  const anyDay = parts[2]!.startsWith("*"), anyWeekday = parts[4]!.startsWith("*");
  const format = zonedFormat(timezone);
  return {
    matches(date) {
      const now = Object.fromEntries(format.formatToParts(date).map((part) => [part.type, part.value]));
      if (!minutes.has(Number(now.minute)) || !hours.has(Number(now.hour)) || !months.has(Number(now.month))) return false;
      const day = days.has(Number(now.day)), weekday = weekdaySet.has(weekdays.indexOf(now.weekday ?? ""));
      // Standard cron: when both day fields are restricted, either one may match.
      return !anyDay && !anyWeekday ? day || weekday : day && weekday;
    },
  };
}

function parseField(value: string, { name, min, max }: (typeof fields)[number]): Set<number> {
  const result = new Set<number>();
  for (const part of value.split(",")) {
    const match = /^(?:(\*)|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(part);
    if (!match) throw new Error(`"${part}" is not valid in the ${name} field of the schedule.`);
    const step = match[4] ? Number(match[4]) : 1;
    const start = match[1] ? min : Number(match[2]);
    const end = match[1] ? max : match[3] ? Number(match[3]) : match[4] ? max : start;
    if (step < 1 || start < min || end > max || start > end) throw new Error(`"${part}" is out of range in the ${name} field of the schedule.`);
    for (let current = start; current <= end; current += step) result.add(current);
  }
  return result;
}

function zonedFormat(timezone: string): Intl.DateTimeFormat {
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: timezone, hourCycle: "h23", minute: "numeric", hour: "numeric", day: "numeric", month: "numeric", weekday: "short" });
  } catch { throw new Error(`"${timezone}" is not a known time zone.`); }
}
