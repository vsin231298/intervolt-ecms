/** Work order pricing, as the office keeps it on the priced work order sheet. */
export const PRICE_STATUSES = ["Priced", "Unpriced", "No Charge", "Billed"] as const;
export type PriceStatus = (typeof PRICE_STATUSES)[number];

export const PRICE_TONE: Record<PriceStatus, "green" | "amber" | "gray" | "blue"> = { Priced: "green", Unpriced: "amber", "No Charge": "gray", Billed: "blue" };
export const priceTone = (s: string | null | undefined) => (s && s in PRICE_TONE ? PRICE_TONE[s as PriceStatus] : "gray");

/** "Priced", "priced ", "N/C" → the sheet's own words; anything else → null. */
export function priceStatusOf(raw: string): PriceStatus | null {
  const s = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (!s) return null;
  if (s === "priced" || s === "priced job") return "Priced";
  if (s === "unpriced" || s === "not priced") return "Unpriced";
  if (s === "no charge" || s === "n/c" || s === "nc") return "No Charge";
  if (s === "billed" || s === "billed already") return "Billed";
  return null;
}

/** Dollar figures in a pricing cell: "$1,500.00" → [1500]; "Billed - $1,880.00" → [1880]; "Original= $9,080/ Extra=$2,960.00" → [9080, 2960]. */
export function amountsIn(raw: string): number[] {
  const s = raw.trim();
  if (/^\d[\d,]*(\.\d{1,2})?$/.test(s)) return [Number(s.replace(/,/g, ""))];
  return [...s.matchAll(/\$\s*(\d[\d,]*(?:\.\d{1,2})?)/g)].map((m) => Number(m[1].replace(/,/g, ""))).filter((n) => Number.isFinite(n));
}

/** A cell that is only an amount ("$900.00", "1,250"), with nothing else to keep as a note. */
export function isPlainAmount(raw: string) {
  return /^\$?\s*\d[\d,]*(\.\d{1,2})?\s*$/.test(raw.trim());
}
