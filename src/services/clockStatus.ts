import { prisma } from "@/lib/db";
import { isoDate, parseDateTimeLocal, today, TZ } from "@/lib/dates";

export type Punch = { id: string; in: Date; out: Date | null; project: { id: string; number: string; name: string } };
export type ClockDayRow = { workerId: string; name: string; on: boolean; punches: Punch[]; hours: number; current: Punch | null };

/** The moment the company-time-zone calendar day begins. */
export function dayStart(day: Date = today()): Date {
  return parseDateTimeLocal(`${isoDate(day)}T00:00`)!;
}

/** h:mm AM/PM in the company time zone. */
export function clockTime(at: Date): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).format(at);
}

/**
 * Every clock-in for one day, grouped by employee: green (on) when they are
 * clocked in right now, red when they punched today but are clocked out.
 * Someone still clocked in from yesterday shows up too.
 */
export async function clockDay(opts: { workerId?: string; projectId?: string; day?: Date } = {}): Promise<ClockDayRow[]> {
  const start = dayStart(opts.day ?? today());
  const next = dayStart(new Date(start.getTime() + 36 * 3_600_000)); // next day's midnight, DST-safe
  const rows = await prisma.clockEntry.findMany({
    where: {
      ...(opts.workerId ? { workerId: opts.workerId } : {}),
      ...(opts.projectId ? { projectId: opts.projectId } : {}),
      OR: [{ clockInAt: { gte: start, lt: next } }, ...(opts.day ? [] : [{ clockOutAt: null }])],
    },
    include: { worker: { select: { name: true } }, project: { select: { id: true, number: true, name: true } } },
    orderBy: { clockInAt: "asc" },
  });
  const now = Date.now();
  const by = new Map<string, ClockDayRow>();
  for (const c of rows) {
    const r = by.get(c.workerId) ?? { workerId: c.workerId, name: c.worker.name, on: false, punches: [], hours: 0, current: null };
    const p: Punch = { id: c.id, in: c.clockInAt, out: c.clockOutAt, project: c.project };
    r.punches.push(p);
    const from = Math.max(c.clockInAt.getTime(), start.getTime());
    r.hours += Math.max(0, ((c.clockOutAt?.getTime() ?? now) - from) / 3_600_000);
    if (!c.clockOutAt) { r.on = true; r.current = p; }
    by.set(c.workerId, r);
  }
  return [...by.values()].sort((a, b) => Number(b.on) - Number(a.on) || a.name.localeCompare(b.name));
}
