import { Badge } from "@/components/ui";
import { FIELD_STATUS } from "@/services/materials";

const TONE: Record<string, "amber" | "blue" | "green" | "gray"> = { REQUESTED: "amber", ORDERED: "blue", PROCESSED: "blue", DELIVERED: "green", RECEIVED: "gray", CANCELLED: "gray" };

export function MaterialStatus({ status }: { status: string }) {
  return <Badge tone={TONE[status] ?? "gray"}>{FIELD_STATUS[status] ?? status}</Badge>;
}
