import { ActionForm, Submit } from "./ActionForm";
import { deletePersonAction } from "@/app/actions/admin";

/** "Delete" with type-the-name confirmation. Hours and history are kept; see admin.deletePerson. */
export function DeletePerson({ name, userId, workerId, back }: { name: string; userId?: string; workerId?: string; back?: string }) {
  return (
    <ActionForm action={deletePersonAction} className="space-y-2 rounded-md border border-red-200 bg-red-50 p-3">
      {userId ? <input type="hidden" name="userId" value={userId} /> : null}
      {workerId ? <input type="hidden" name="workerId" value={workerId} /> : null}
      {back ? <input type="hidden" name="back" value={back} /> : null}
      <p className="text-sm font-medium text-red-800">Delete {name}</p>
      <p className="text-xs text-red-700">Removes their login so the email can be used again, and takes them off every list. Past hours, clock-ins and job history are kept under an inactive profile with their name.</p>
      <label className="block text-xs text-red-800">Type <b>{name}</b> to confirm<input name="confirm" required autoComplete="off" className="input mt-1" /></label>
      <Submit className="btn btn-sm bg-red-600 text-white hover:bg-red-700" pendingText="Deleting…">Delete</Submit>
    </ActionForm>
  );
}
