import { redirect } from "next/navigation";

/** Old link: the board now lives in Employee Schedule. */
export default function DispatchRedirect() {
  redirect("/schedule?view=board");
}
