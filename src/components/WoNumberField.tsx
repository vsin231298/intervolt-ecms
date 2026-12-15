import { prisma } from "@/lib/db";
import { peekWorkOrderNumber } from "@/lib/numbering";
import { Field } from "./ui";

/** Work order number for a new job: admins can type their own, everyone else sees the next one. */
export async function WoNumberField({ role }: { role: string }) {
  const next = await peekWorkOrderNumber(prisma);
  if (role !== "ADMIN") {
    return <Field label="Work order #"><p className="input bg-slate-50 font-mono text-slate-600">{next} <span className="font-sans text-xs text-slate-400">(given when saved)</span></p></Field>;
  }
  return (
    <Field label="Work order #" hint="Next number is filled in. Type over it to use your own.">
      <input name="woNumber" defaultValue={next} className="input font-mono" autoComplete="off" />
    </Field>
  );
}
