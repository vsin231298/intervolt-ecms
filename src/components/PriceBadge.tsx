import { Badge } from "@/components/ui";
import { money } from "@/lib/money";
import { priceTone } from "@/lib/pricing";

/** Billing status from the priced work order sheet, with the amount when the viewer may see money. */
export function PriceBadge({ status, amount, showMoney }: { status: string | null; amount?: unknown; showMoney?: boolean }) {
  if (!status && amount == null) return null;
  const amt = showMoney && amount != null ? money(Number(amount)) : null;
  return <Badge tone={priceTone(status)}>{[status ?? "Amount", amt].filter(Boolean).join(" · ")}</Badge>;
}
