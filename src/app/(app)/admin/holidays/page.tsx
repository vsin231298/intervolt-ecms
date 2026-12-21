import { requireUser } from "@/lib/auth";
import { addDays, fmtDate, today } from "@/lib/dates";
import { HOLIDAY_DEFAULTS, holidayOn, nextShowing, type Holiday } from "@/lib/holidays";
import { holidaySettings } from "@/services/holidays";
import { holidaySwitchAction } from "@/app/actions/holidays";
import { ActionForm, Submit } from "@/components/ActionForm";
import { HolidayEditor } from "@/components/HolidayEditor";
import { Badge, Card, PageHeader } from "@/components/ui";

export const metadata = { title: "Holiday themes" };

export default async function HolidaysPage() {
  await requireUser("admin.settings");
  const { enabled, list } = await holidaySettings();
  const now = today();
  const active = enabled ? holidayOn(list, now) : null;
  const rows = list
    .map((h) => ({ h, next: nextShowing(h, now) }))
    .sort((a, b) => (a.next?.from.getTime() ?? Infinity) - (b.next?.from.getTime() ?? Infinity));
  const blank: Holiday = { id: "new", name: "", enabled: true, rule: "date", month: now.getUTCMonth() + 1, day: now.getUTCDate(), year: null, daysBefore: 0, daysAfter: 0, main: "#1e3962", accent: "#d4521c", greeting: "", lights: true, falling: "none" };
  return (
    <div className="max-w-4xl space-y-6">
      <PageHeader title="Holiday themes" subtitle="On these days the app changes its colours and shows a greeting for everyone, then goes back to normal by itself." actions={
        <ActionForm action={holidaySwitchAction}><input type="hidden" name="on" value={enabled ? "0" : "1"} /><Submit className={enabled ? "btn btn-secondary" : "btn btn-primary"}>{enabled ? "Turn all off" : "Turn holiday themes on"}</Submit></ActionForm>
      } />
      {enabled ? null : <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">Holiday themes are off. The app keeps its normal look every day.</p>}
      <div className="space-y-3">
        {rows.map(({ h, next }) => (
          <details key={h.id} className="card">
            <summary className="flex flex-wrap items-center gap-3 px-4 py-3">
              <span className="flex overflow-hidden rounded ring-1 ring-slate-200" aria-hidden="true"><span className="h-5 w-5" style={{ background: h.main }} /><span className="h-5 w-5" style={{ background: h.accent }} /></span>
              <span className="font-medium">{h.name}</span>
              <span className="text-sm text-slate-500">{!next ? "Date has passed" : next.from.getTime() === next.to.getTime() ? fmtDate(next.from) : `${fmtDate(next.from)} to ${fmtDate(next.to)}`}</span>
              <span className="ml-auto flex items-center gap-3">
                {active?.id === h.id ? <Badge tone="green">On today</Badge> : h.enabled ? null : <Badge>Off</Badge>}
                <span className="link text-sm">Edit</span>
              </span>
            </summary>
            <div className="border-t border-slate-100 p-4">
              <HolidayEditor holiday={h} dateYear={h.year ?? (next ? addDays(next.from, h.daysBefore) : now).getUTCFullYear()} builtIn={HOLIDAY_DEFAULTS.some((d) => d.id === h.id)} />
            </div>
          </details>
        ))}
      </div>
      <Card title="Add another day">
        <p className="mb-4 text-sm text-slate-600">For example a company anniversary or Diwali. If the date moves each year, untick &quot;Every year&quot; and update it when the next one is known.</p>
        <HolidayEditor holiday={blank} dateYear={now.getUTCFullYear()} fresh />
      </Card>
    </div>
  );
}
