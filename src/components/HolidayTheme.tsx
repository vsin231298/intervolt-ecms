import { themeVars, type Holiday, type Scene } from "@/lib/holidays";
import { SceneArt } from "./HolidayArt";

type Look = Pick<Holiday, "main" | "accent" | "greeting" | "scene" | "falling">;

/** Recolours the whole page by overriding the brand variables in globals.css. Colours are validated as #rrggbb. */
export function HolidayColours({ holiday }: { holiday: Look }) {
  const css = Object.entries(themeVars(holiday)).map(([k, v]) => `${k}:${v}`).join(";");
  const motif = MOTIFS[holiday.scene];
  const side = motif ? `.holiday-side{background-image:url("data:image/svg+xml,${encodeURIComponent(motif)}")}` : "";
  return <style dangerouslySetInnerHTML={{ __html: `:root{${css}}${side}` }} />;
}

/** Faint repeating pattern for the menu, so the whole app feels different and not only the strip. */
const tile = (w: number, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${w}" fill="#fff" stroke="#fff" fill-opacity=".09" stroke-opacity=".12">${body}</svg>`;
const flake = (x: number, y: number, r: number) => [0, 60, 120].map((a) => `<path d="M-${r} 0H${r}M${r * 0.6} -${r * 0.3}L${r * 0.35} 0L${r * 0.6} ${r * 0.3}M-${r * 0.6} -${r * 0.3}L-${r * 0.35} 0L-${r * 0.6} ${r * 0.3}" transform="translate(${x} ${y}) rotate(${a})"/>`).join("");
const rays = (x: number, y: number, r: number) => Array.from({ length: 10 }, (_, i) => `<path d="M${r * 0.35} 0H${r}" transform="translate(${x} ${y}) rotate(${i * 36})"/>`).join("");
const maple = (x: number, y: number, s: number) => `<path stroke="none" transform="translate(${x} ${y}) scale(${s})" d="M0 -20L4 -12L8 -14L6 -3L12 -8L13 -5L20 -6L17 1L20 3L9 11L10 15L1 13.500L1 21H-1L-1 13.500L-10 15L-9 11L-20 3L-17 1L-20 -6L-13 -5L-12 -8L-6 -3L-8 -14L-4 -12Z"/>`;
const leaf = (x: number, y: number, a: number) => `<path stroke="none" d="M0 -18Q16 -4 0 18Q-16 -4 0 -18Z" transform="translate(${x} ${y}) rotate(${a})"/><path d="M0 -12V24" transform="translate(${x} ${y}) rotate(${a})"/>`;
const bat = (x: number, y: number, s: number) => `<path stroke="none" transform="translate(${x} ${y}) scale(${s})" d="M0 -3L2 -6L3.5 -2Q9 -8 18 -5Q14 -2 14 3Q10 0 7 4Q4 2 0 7Q-4 2 -7 4Q-10 0 -14 3Q-14 -2 -18 -5Q-9 -8 -3.5 -2L-2 -6Z"/>`;
const MOTIFS: Partial<Record<Scene, string>> = {
  christmas: tile(120, flake(30, 32, 16) + flake(90, 88, 11)),
  fireworks: tile(140, rays(38, 40, 24) + rays(104, 104, 15)),
  canada: tile(130, maple(34, 36, 1) + maple(98, 98, 0.7)),
  harvest: tile(130, leaf(34, 36, 35) + leaf(96, 96, -50)),
  halloween: tile(130, bat(36, 32, 1.3) + bat(98, 94, 0.9)),
};

/** What fills the strip behind the drawing. Colours follow the holiday's own where they can. */
const SKY: Record<Scene, string> = {
  christmas: "linear-gradient(var(--color-brand-900), var(--color-brand-500))",
  fireworks: "linear-gradient(#0b0b14, #34344a)",
  canada: "#ffffff",
  harvest: "linear-gradient(#b4500f, #e39a2d)",
  halloween: "linear-gradient(var(--color-brand-900), var(--color-brand-600) 45%, #c2570c)",
  lights: "var(--color-brand-700)",
  none: "var(--color-brand-700)",
};

/** The ground between the two drawings, so the scene runs the full width. */
const GROUND: Partial<Record<Scene, string>> = { christmas: "h-[8%] bg-white", harvest: "h-[4%] bg-[#5c3a12]", halloween: "h-[3%] bg-[#0b0614]" };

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
function FallingPieces({ holiday, count, reach, fall, repeat }: { holiday: Look; count: number; /** How far in from each side pieces fall, in % of the width. */ reach: number; fall: string; repeat: number | "infinite" }) {
  if (holiday.falling === "none") return null;
  const colours = holiday.falling === "leaves" ? ["#facc15", "#9a3412", "#fde68a"] : [holiday.accent, "#ffd166", holiday.scene === "canada" ? holiday.main : "#ffffff"];
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true" style={{ "--fall": fall } as React.CSSProperties}>
      {Array.from({ length: count }, (_, i) => {
        const size = 4 + ((i * 7) % 5);
        const seconds = 7 + ((i * 5) % 7);
        // Keep to the outer sides, clear of the greeting in the middle.
        const x = (i * 23.6) % reach;
        const shape: React.CSSProperties =
          holiday.falling === "snow" ? { width: size, height: size, borderRadius: "50%", background: "#ffffff", opacity: 0.85 }
          : holiday.falling === "confetti" ? { width: size, height: size * 1.8, borderRadius: 1, background: colours[i % 3] }
          : { width: size * 1.7, height: size * 1.7, borderRadius: "0 80% 0 80%", background: colours[i % 3] };
        return <span key={i} className="holiday-piece" style={{ ...shape, left: `${i % 2 ? x : 99 - x}%`, animationDuration: `${seconds}s`, animationDelay: `${(i * 1.7) % 9}s`, animationIterationCount: repeat }} />;
      })}
    </div>
  );
}

/** Illustrated greeting strip under the header. It scrolls away with the page, and the falling pieces stop after a few rounds. */
export function HolidayBand({ holiday, id = "holiday-lights" }: { holiday: Look; id?: string }) {
  const { scene, greeting } = holiday;
  if (!greeting && scene === "none" && holiday.falling === "none") return null;
  const drawn = scene !== "lights" && scene !== "none";
  return (
    <div className={`no-print relative overflow-hidden ${drawn ? "h-22 sm:h-26" : ""} ${scene === "canada" ? "border-b border-slate-200 text-brand-600" : "text-white"}`} style={{ background: SKY[scene] }}>
      {drawn ? (
        <>
          {GROUND[scene] ? <div className={`absolute inset-x-0 bottom-0 ${GROUND[scene]}`} /> : null}
          <SceneArt scene={scene} side="left" className={`absolute bottom-0 left-0 h-full w-24 sm:w-62 ${scene === "canada" ? "" : "mask-r-from-70%"}`} />
          <SceneArt scene={scene} side="right" className={`absolute bottom-0 right-0 h-full w-24 sm:w-62 ${scene === "canada" ? "" : "mask-l-from-70%"}`} />
        </>
      ) : null}
      <FallingPieces holiday={holiday} count={18} reach={19} fall="120px" repeat={3} />
      {scene === "lights" ? <Lights accent={holiday.accent} id={id} /> : null}
      {drawn ? (
        <p className="absolute inset-x-24 inset-y-0 flex items-center justify-center text-balance px-2 text-center text-base font-bold leading-snug sm:inset-x-62 sm:text-xl">{greeting}</p>
      ) : (
        <p className={`relative min-h-3 px-4 text-center text-sm font-semibold ${scene === "lights" ? "pb-2.5 pt-0.5" : "py-2.5"}`}>{greeting}</p>
      )}
    </div>
  );
}

/** Full-page scene behind the sign-in card. */
export function HolidayScene({ holiday }: { holiday: Look }) {
  const { scene } = holiday;
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" style={scene === "lights" || scene === "none" || scene === "canada" ? undefined : { background: SKY[scene] }}>
      <SceneArt scene={scene} side="left" className="absolute bottom-0 left-0 h-20 w-1/2 sm:h-64 lg:h-80" />
      <SceneArt scene={scene} side="right" className="absolute bottom-0 right-0 h-20 w-1/2 sm:h-64 lg:h-80" />
      <FallingPieces holiday={holiday} count={36} reach={34} fall="105vh" repeat="infinite" />
      {scene === "lights" ? <Lights accent={holiday.accent} id="holiday-lights" /> : null}
    </div>
  );
}
