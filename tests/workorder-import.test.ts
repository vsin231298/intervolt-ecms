import { describe, expect, it } from "vitest";
import { groupClients, woNumber } from "../scripts/import-work-orders";

describe("old work order sheet", () => {
  it("reads the work order number however it was typed", () => {
    expect(woNumber("VOLT-WO-0001")).toBe(1);
    expect(woNumber("VOLT-WO-000827")).toBe(827);
    expect(woNumber("VOLT-WO00109/already has a folder")).toBe(109);
    expect(woNumber("Priced Job")).toBeNull();
    expect(woNumber("6704")).toBeNull();
  });
  it("puts spellings of the same client together, but not different people", () => {
    const g = groupClients(["Dynacare", "Dynacare", "dyna care", "Dynacare H/O", "Nameres", "Nameres", "Nameres", "Namares", "Namares", "Namares", "George", "George", "George", "George Vrachas"]);
    expect(g.of("Dynacare H/O")).toBe("Dynacare");
    expect(g.of("dyna care")).toBe("Dynacare");
    expect(g.of("Namares")).toBe("Nameres");
    expect(g.of("George Vrachas")).toBe("George Vrachas");
  });
});
