import { clsx } from "@/components/ui";
import { clockTime, type ClockDayRow } from "@/services/clockStatus";

/** Big, clear green / red pill for clocked in or out. */
export function ClockPill({ on, big }: { on: boolean; big?: boolean }) {
  return (
    <span className={clsx("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full font-semibold text-white", big ? "px-3 py-1 text-sm" : "px-2.5 py-0.5 text-xs", on ? "bg-emerald-600" : "bg-red-600")}>
      <span className={clsx("inline-block rounded-full bg-white", big ? "h-2.5 w-2.5" : "h-2 w-2", on && "animate-pulse")} />
      {on ? "Clocked in" : "Clocked out"}
    </span>
  );
}

/** "7:02 AM – 11:30 AM" per punch, newest last; an open one ends in "now". */
export function PunchList({ row, showJob }: { row: ClockDayRow; showJob?: boolean }) {
  return (
    <ol className="space-y-0.5">
      {row.punches.map((p, i) => (
        <li key={p.id} className="whitespace-nowrap text-xs">
          <span className="text-slate-400">{i + 1}.</span>{" "}
          <span className="font-medium text-emerald-700">In {clockTime(p.in)}</span>
          {" – "}
          {p.out ? <span className="font-medium text-red-700">Out {clockTime(p.out)}</span> : <span className="font-semibold text-emerald-700">now</span>}
          {showJob ? <span className="text-slate-500"> · {p.project.name}</span> : null}
        </li>
      ))}
    </ol>
  );
}

export function hoursText(h: number) {
  const m = Math.round(h * 60);
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}
