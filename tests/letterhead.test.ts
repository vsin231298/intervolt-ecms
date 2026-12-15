import { describe, expect, it } from "vitest";
import { letterheadPdf, letterTotals } from "@/lib/letterhead";

describe("letterhead PDF", () => {
  it("adds up lines and HST", () => {
    const lines = [{ description: "A", amount: 740 }, { description: "B", amount: 480 }, { description: "Labour", amount: 1140 }];
    expect(letterTotals(lines, 13)).toEqual({ subtotal: 2360, tax: 306.8, total: 2666.8 });
    expect(letterTotals(lines, null)).toEqual({ subtotal: 2360, tax: 0, total: 2360 });
  });
  it("makes a PDF even with many lines (one footer per page, no blank pages)", async () => {
    const lines = Array.from({ length: 60 }, (_, i) => ({ description: `Line ${i + 1}`, qty: 1, unit: "ea", unitPrice: 10, amount: 10 }));
    const pdf = await letterheadPdf({ title: "Change Order", to: "Client", date: "December 15, 2026", lines, hstPercent: 13, signature: true });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    const pages = (pdf.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length;
    expect(pages).toBeGreaterThanOrEqual(2);
    expect(pages).toBeLessThanOrEqual(3);
  });
});
