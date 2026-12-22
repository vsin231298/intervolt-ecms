/** Holiday themes: which day gets which theme, and who may change them. */
import { describe, it, expect, beforeAll } from "vitest";
import { resetDb, makeUser } from "./helpers";
import { HOLIDAY_DEFAULTS, holidayOn, nextShowing, parseHolidays, whiteContrast, type Holiday } from "@/lib/holidays";
import { dayOf, parseDate } from "@/lib/dates";
import { holidaySettings, resetHoliday, saveHoliday } from "@/services/holidays";
import type { Actor } from "@/lib/actor";

const on = (iso: string, list: Holiday[] = HOLIDAY_DEFAULTS) => holidayOn(list, parseDate(iso)!)?.id ?? null;
const edit = (id: string, change: Partial<Holiday>) => HOLIDAY_DEFAULTS.map((h) => (h.id === id ? { ...h, ...change } : h));

describe("which theme is on", () => {
  it("starts and ends by date, across the year end", () => {
    expect(["2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"].map((d) => on(d))).toEqual([null, "christmas", "christmas", "christmas", null]);
    expect(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"].map((d) => on(d))).toEqual([null, "new-year", "new-year", null]);
  });
  it("follows the Toronto calendar day, not UTC", () => {
    expect(holidayOn(HOLIDAY_DEFAULTS, dayOf(new Date("2026-12-24T04:30:00Z")))).toBeNull(); // 11:30 pm on the 23rd
    expect(holidayOn(HOLIDAY_DEFAULTS, dayOf(new Date("2026-12-27T04:30:00Z")))?.id).toBe("christmas"); // 11:30 pm on the 26th
  });
  it("Thanksgiving is the second Monday of October", () => {
    for (const d of ["2026-10-12", "2027-10-11", "2028-10-09", "2029-10-08", "2030-10-14"]) expect(on(d)).toBe("thanksgiving");
    expect(on("2027-10-12")).toBeNull();
  });
  it("the closest day wins when two overlap", () => {
    const list = edit("christmas", { daysAfter: 14 });
    expect(on("2026-12-30", list)).toBe("christmas");
    expect(on("2026-12-31", list)).toBe("new-year");
    expect(on("2027-01-01", list)).toBe("new-year");
  });
  it("skips holidays that are off and one-time days in other years", () => {
    expect(on("2026-12-25", edit("christmas", { enabled: false }))).toBeNull();
    const once = edit("halloween", { id: "open-house", month: 11, day: 8, year: 2026 });
    expect(on("2026-11-08", once)).toBe("open-house");
    expect(on("2027-11-08", once)).toBeNull();
    expect(nextShowing(once.find((h) => h.id === "open-house")!, parseDate("2026-12-01")!)).toBeNull();
  });
  it("built-in colours are readable and survive the same checks as edits", () => {
    expect(parseHolidays(HOLIDAY_DEFAULTS)).toEqual(HOLIDAY_DEFAULTS);
    for (const h of HOLIDAY_DEFAULTS) expect(whiteContrast(h.main)).toBeGreaterThanOrEqual(4.5);
    expect(parseHolidays([{ id: "x" }])).toBe(HOLIDAY_DEFAULTS);
  });
  it("every built-in day has its own picture, and lists saved before pictures existed keep their edits", () => {
    expect(new Set(HOLIDAY_DEFAULTS.map((h) => h.scene)).size).toBe(HOLIDAY_DEFAULTS.length);
    const old = HOLIDAY_DEFAULTS.map(({ scene: _scene, ...h }) => ({ ...h, lights: true, greeting: "Edited" }));
    const parsed = parseHolidays([...old, { ...old[0], id: "custom-1" }]);
    expect(parsed.map((h) => h.scene)).toEqual([...HOLIDAY_DEFAULTS.map((h) => h.scene), "lights"]);
    expect(parsed[0].greeting).toBe("Edited");
  });
});

describe("changing them", () => {
  let admin: Actor, sparky: Actor;
  const christmas = HOLIDAY_DEFAULTS[0];
  beforeAll(async () => {
    expect(process.env.DATABASE_URL).toContain("_test");
    await resetDb();
    admin = await makeUser("Vik Admin", "ADMIN");
    sparky = await makeUser("Jordan Silva", "ELECTRICIAN");
  });
  it("an admin edits, adds, removes and restores; others can't", async () => {
    await saveHoliday(admin, { ...christmas, daysBefore: 10, greeting: "Happy holidays" });
    expect((await holidaySettings()).list[0]).toMatchObject({ daysBefore: 10, greeting: "Happy holidays" });
    const added = await saveHoliday(admin, { ...christmas, id: "", name: "Company anniversary", month: 5, day: 4 });
    expect((await holidaySettings()).list).toHaveLength(HOLIDAY_DEFAULTS.length + 1);
    await resetHoliday(admin, added.id);
    await resetHoliday(admin, "christmas");
    expect((await holidaySettings()).list).toEqual(HOLIDAY_DEFAULTS);
    await expect(saveHoliday(sparky, christmas)).rejects.toThrow();
    await expect(resetHoliday(sparky, "christmas")).rejects.toThrow();
  });
  it("refuses unreadable colours, colours that aren't colours, and dates that don't exist", async () => {
    await expect(saveHoliday(admin, { ...christmas, main: "#ffff00" })).rejects.toThrow(/darker/);
    await expect(saveHoliday(admin, { ...christmas, main: "red;}</style>" })).rejects.toThrow();
    await expect(saveHoliday(admin, { ...christmas, month: 2, day: 31 })).rejects.toThrow(/doesn't exist/);
  });
});
