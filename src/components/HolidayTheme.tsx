import { themeVars, type Holiday } from "@/lib/holidays";

type Look = Pick<Holiday, "main" | "accent" | "greeting" | "lights" | "falling">;

/** Recolours the whole page by overriding the brand variables in globals.css. Colours are validated as #rrggbb. */
export function HolidayColours({ holiday }: { holiday: Look }) {
  const css = Object.entries(themeVars(holiday)).map(([k, v]) => `${k}:${v}`).join(";");
  return <style>{`:root{${css}}`}</style>;
}

/** A string of site lights in the holiday's colours. The pattern repeats, so it fits any width. */
function Lights({ accent, id }: { accent: string; id: string }) {
  const bulbs = [accent, "#ffd166", "#ffffff"];
  return (
    <svg className="block h-6 w-full" aria-hidden="true">
      <defs>
        <pattern id={id} width="120" height="24" patternUnits="userSpaceOnUse">
          <path d="M0 2 Q60 16 120 2" fill="none" stroke="#ffffff" strokeOpacity="0.45" strokeWidth="1.25" />
          {bulbs.map((c, i) => {
            const x = 20 + i * 40;
            const y = i === 1 ? 9 : 6;
            return (
              <g key={c + i}>
                <rect x={x - 2} y={y - 1} width="4" height="4" rx="1" fill="#0f172a" />
                <g className="holiday-bulb" style={{ animationDelay: `${i * -1.1}s` }}>
                  <circle cx={x} cy={y + 7} r="6.5" fill={c} fillOpacity="0.25" />
                  <ellipse cx={x} cy={y + 7} rx="3.2" ry="4.4" fill={c} stroke="#ffffff" strokeOpacity="0.5" strokeWidth="0.6" />
                </g>
              </g>
            );
          })}
        </pattern>
      </defs>
      <rect width="100%" height="24" fill={`url(#${id})`} />
    </svg>
  );
}

/** Snow, confetti or leaves. Positions come from the index so server and browser draw the same thing. */
function FallingPieces({ holiday, count, fall, repeat }: { holiday: Look; count: number; fall: string; repeat: number | "infinite" }) {
  if (holiday.falling === "none") return null;
  const colours = holiday.falling === "leaves" ? ["#d97706", "#b45309", "#facc15"] : [holiday.accent, "#ffd166", "#ffffff"];
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true" style={{ "--fall": fall } as React.CSSProperties}>
      {Array.from({ length: count }, (_, i) => {
        const size = 4 + ((i * 7) % 5);
        const seconds = 7 + ((i * 5) % 7);
        const shape: React.CSSProperties =
          holiday.falling === "snow" ? { width: size, height: size, borderRadius: "50%", background: "#ffffff", opacity: 0.75 }
          : holiday.falling === "confetti" ? { width: size, height: size * 1.8, borderRadius: 1, background: colours[i % 3] }
          : { width: size * 1.7, height: size * 1.7, borderRadius: "0 80% 0 80%", background: colours[i % 3] };
        return <span key={i} className="holiday-piece" style={{ ...shape, left: `${(i * 61.8) % 100}%`, animationDuration: `${seconds}s`, animationDelay: `${(i * 1.7) % 9}s`, animationIterationCount: repeat }} />;
      })}
    </div>
  );
}

/** Greeting strip under the header. It scrolls away with the page, and the falling pieces stop after a few rounds. */
export function HolidayBand({ holiday, id = "holiday-lights" }: { holiday: Look; id?: string }) {
  if (!holiday.greeting && !holiday.lights && holiday.falling === "none") return null;
  return (
    <div className="no-print relative overflow-hidden bg-brand-700 text-white">
      <FallingPieces holiday={holiday} count={18} fall="90px" repeat={3} />
      {holiday.lights ? <Lights accent={holiday.accent} id={id} /> : null}
      <p className={`relative min-h-3 px-4 text-center text-sm font-semibold ${holiday.lights ? "pb-2.5 pt-0.5" : "py-2.5"}`}>{holiday.greeting}</p>
    </div>
  );
}

/** Full-page decoration behind the sign-in card. */
export function HolidayScene({ holiday }: { holiday: Look }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <FallingPieces holiday={holiday} count={36} fall="105vh" repeat="infinite" />
      {holiday.lights ? <Lights accent={holiday.accent} id="holiday-lights" /> : null}
    </div>
  );
}
