import { describe, expect, it } from "vitest";
import { amountsIn, isPlainAmount, priceStatusOf } from "@/lib/pricing";
import { looksLikeSameJob, priceFor, type PRow } from "../scripts/import-work-order-prices";
import { pricingSchema } from "@/services/projects";

const row = (o: Partial<PRow>): PRow => ({ client: "", address: "", work: "", date: null, crew: "", wo: "", pricing: "", status: "", ...o });

describe("priced work order sheet", () => {
  it("reads amounts and statuses the way the office writes them", () => {
    expect(amountsIn("$1,500.00")).toEqual([1500]);
    expect(amountsIn("Billed - $1,880.00")).toEqual([1880]);
    expect(amountsIn("Original= $9,080/ Extra=$2,960.00")).toEqual([9080, 2960]);
    expect(isPlainAmount("$900.00 ")).toBe(true);
    expect(isPlainAmount("Included in 12")).toBe(false);
    expect(priceStatusOf(" priced ")).toBe("Priced");
    expect(priceStatusOf("N/C")).toBe("No Charge");
    expect(priceStatusOf("Ongoing bill")).toBeNull();
  });

  it("one row: status, amount and description", () => {
    const p = priceFor([row({ work: "Run new 8/3 line", pricing: "$900.00", status: "Priced" })]);
    expect(p).toEqual({ status: "Priced", amount: 900, note: null, description: "Run new 8/3 line" });
  });

  it("several visits: adds the prices, keeps 'Included in' as a note, counts a repeated price once", () => {
    const p = priceFor([
      row({ date: "2025-07-08", crew: "Paul", work: "Filters", pricing: "$8,980.00", status: "Priced" }),
      row({ date: "2025-07-09", crew: "Paul", work: "More filters", pricing: "Included in 12", status: "Priced" }),
      row({ date: "2025-07-14", pricing: "Included in 12", status: "Priced" }),
      row({ date: "2025-08-11", pricing: "$285.00", status: "Priced" }),
    ]);
    expect(p.amount).toBe(9265);
    expect(p.note).toBe("2025-07-09, 2025-07-14: Included in 12");
    expect(p.description).toBe("2025-07-08 · Paul\nFilters\n\n2025-07-09 · Paul\nMore filters");
    const twice = priceFor([row({ date: "2025-09-04", pricing: "$13,800.00", status: "Priced" }), row({ date: "2025-09-05", pricing: "$13,800.00", status: "Priced" })]);
    expect(twice.amount).toBe(13800);
    expect(twice.note).toContain("counted once");
  });

  it("leaves the amount empty when the cell has two prices or only a material figure", () => {
    expect(priceFor([row({ pricing: "Original= $9,080/ Extra=$2,960.00", status: "Priced" })]).amount).toBeNull();
    expect(priceFor([row({ pricing: "Need to ask George- Material= $165", status: "Unpriced" })])).toMatchObject({ amount: null, status: "Unpriced" });
    expect(priceFor([row({ pricing: "Billed", status: "" })]).status).toBe("Billed");
  });

  it("only updates a job that looks like the same work", () => {
    const job = { name: "Nameres - 192 and 194 dunn", location: "192 Dunn Ave", siteContactName: "Nameres", client: "Nameres", startDate: new Date("2025-07-07T00:00:00Z"), finishDate: new Date("2025-07-07T00:00:00Z") };
    expect(looksLikeSameJob([row({ client: "Namerese", address: "192,194 Dunn Ave" })], job)).toBe(true);
    expect(looksLikeSameJob([row({ client: "JPS", address: "x", date: "2025-07-08" })], job)).toBe(true);
    expect(looksLikeSameJob([row({ client: "MAGDA", address: "140 Mortimer Ave", date: "2026-03-01" })], job)).toBe(false);
  });

  it("job page: blank clears, missing field is left alone", () => {
    expect(pricingSchema.parse({ priceStatus: "", priceAmount: "$1,250.50", priceNote: " " })).toEqual({ priceStatus: null, priceAmount: 1250.5, priceNote: null });
    expect(pricingSchema.parse({})).toEqual({});
    expect(() => pricingSchema.parse({ priceStatus: "Paid" })).toThrow();
  });
});
