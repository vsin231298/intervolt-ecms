/**
 * Holiday themes: which one is on today, and the colours it uses.
 * Pure functions and types only (shared by the server, the settings page and the tests).
 */
import { z } from "zod";
import { DAY } from "./dates";

export const FALLING = ["none", "snow", "confetti", "leaves"] as const;
export type Falling = (typeof FALLING)[number];

/** The drawing in the strip and on the sign-in page. */
export const SCENES = ["christmas", "fireworks", "canada", "harvest", "halloween", "lights", "none"] as const;
export type Scene = (typeof SCENES)[number];

const hex = z.string().trim().toLowerCase().regex(/^#[0-9a-f]{6}$/, "Pick a colour");
export const holidaySchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,40}$/),
  name: z.string().trim().min(1, "Enter a name").max(60),
  enabled: z.boolean(),
  /** "date" = month and day below; "thanksgiving" = second Monday of October (Canada). */
  rule: z.enum(["date", "thanksgiving"]),
  month: z.number().int().min(1).max(12),
  day: z.number().int().min(1).max(31),
  /** Only that year (for days that move); null = every year. */
  year: z.number().int().min(2000).max(2200).nullable(),
  daysBefore: z.number().int().min(0, "Use 0 to 60 days").max(60, "Use 0 to 60 days"),
  daysAfter: z.number().int().min(0, "Use 0 to 60 days").max(60, "Use 0 to 60 days"),
  main: hex.refine((c) => whiteContrast(c) >= 4.5, "Too light for white text. Pick a darker colour"),
  accent: hex.refine((c) => whiteContrast(c) >= 3, "Too light for white text. Pick a darker colour"),
  greeting: z.string().trim().max(120),
  scene: z.enum(SCENES),
  falling: z.enum(FALLING),
});
export type Holiday = z.infer<typeof holidaySchema>;

const builtIn = (h: Pick<Holiday, "id" | "name" | "month" | "day" | "main" | "accent" | "greeting"> & Partial<Holiday>): Holiday =>
  ({ enabled: true, rule: "date", year: null, daysBefore: 0, daysAfter: 0, scene: "lights", falling: "none", ...h });

export const HOLIDAY_DEFAULTS: Holiday[] = [
  builtIn({ id: "christmas", name: "Christmas", month: 12, day: 25, daysBefore: 1, daysAfter: 1, main: "#14532d", accent: "#c62828", greeting: "Merry Christmas from Intervolt Electric", scene: "christmas", falling: "snow" }),
  builtIn({ id: "new-year", name: "New Year", month: 1, day: 1, daysBefore: 1, main: "#2b2b36", accent: "#a16207", greeting: "Happy New Year from Intervolt Electric", scene: "fireworks" }),
  builtIn({ id: "canada-day", name: "Canada Day", month: 7, day: 1, main: "#a31621", accent: "#d62839", greeting: "Happy Canada Day", scene: "canada", falling: "confetti" }),
  builtIn({ id: "thanksgiving", name: "Thanksgiving", rule: "thanksgiving", month: 10, day: 12, main: "#6b3410", accent: "#c2570c", greeting: "Happy Thanksgiving", scene: "harvest", falling: "leaves" }),
  builtIn({ id: "halloween", name: "Halloween", month: 10, day: 31, main: "#3b1d5e", accent: "#d4521c", greeting: "Happy Halloween", scene: "halloween" }),
];

/** Lists saved before scenes existed only had lights on or off: give the built-in days their own scene. */
function withScene(raw: unknown) {
  if (typeof raw !== "object" || raw === null || "scene" in raw) return raw;
  const { lights, ...h } = raw as Record<string, unknown>;
  return { ...h, scene: HOLIDAY_DEFAULTS.find((d) => d.id === h.id)?.scene ?? (lights ? "lights" : "none") };
}

/** Saved list, or the originals when nothing (or something unreadable) is saved. */
export function parseHolidays(raw: unknown): Holiday[] {
  const r = z.array(z.preprocess(withScene, holidaySchema)).safeParse(raw);
  return r.success ? r.data : HOLIDAY_DEFAULTS;
}

/** The day itself in a given year (UTC midnight, like dates.today()), or null if it doesn't happen that year. */
export function holidayDate(h: Holiday, year: number): Date | null {
  if (h.rule === "thanksgiving") {
    const firstWeekday = new Date(Date.UTC(year, 9, 1)).getUTCDay();
    return new Date(Date.UTC(year, 9, 1 + ((8 - firstWeekday) % 7) + 7));
  }
  if (h.year !== null && h.year !== year) return null;
  return new Date(Date.UTC(year, h.month - 1, h.day));
}

const datesAround = (h: Holiday, on: Date) =>
  [-1, 0, 1].map((n) => holidayDate(h, on.getUTCFullYear() + n)).filter((d): d is Date => d !== null);

/** The theme for a calendar day. When two overlap, the one whose own day is closest wins. */
export function holidayOn(list: Holiday[], on: Date): Holiday | null {
  let best: Holiday | null = null;
  let bestGap = Infinity;
  for (const h of list) {
    if (!h.enabled) continue;
    for (const d of datesAround(h, on)) {
      const diff = Math.round((on.getTime() - d.getTime()) / DAY);
      if (diff < -h.daysBefore || diff > h.daysAfter || Math.abs(diff) >= bestGap) continue;
      best = h;
      bestGap = Math.abs(diff);
    }
  }
  return best;
}

/** First and last day of the current or next showing; null when a one-time day has passed. */
export function nextShowing(h: Holiday, on: Date): { from: Date; to: Date } | null {
  return datesAround(h, on)
    .map((d) => ({ from: new Date(d.getTime() - h.daysBefore * DAY), to: new Date(d.getTime() + h.daysAfter * DAY) }))
    .find((s) => s.to >= on) ?? null;
}

// ─────────────── Colours ───────────────

const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));

/** WCAG contrast ratio of white text on the colour. */
export function whiteContrast(c: string): number {
  const [r, g, b] = rgb(c).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}

function mix(c: string, other: string, amount: number): string {
  const o = rgb(other);
  return "#" + rgb(c).map((v, i) => Math.round(v + (o[i] - v) * amount).toString(16).padStart(2, "0")).join("");
}

/** The brand colour variables from globals.css, recoloured. Every page follows these. */
export function themeVars({ main, accent }: Pick<Holiday, "main" | "accent">): Record<string, string> {
  return {
    "--color-brand-50": mix(main, "#ffffff", 0.93),
    "--color-brand-100": mix(main, "#ffffff", 0.83),
    "--color-brand-200": mix(main, "#ffffff", 0.66),
    "--color-brand-500": mix(main, "#ffffff", 0.18),
    "--color-brand-600": main,
    "--color-brand-700": mix(main, "#000000", 0.2),
    "--color-brand-900": mix(main, "#000000", 0.42),
    "--color-accent-50": mix(accent, "#ffffff", 0.92),
    "--color-accent-500": accent,
    "--color-accent-600": mix(accent, "#000000", 0.14),
  };
}
