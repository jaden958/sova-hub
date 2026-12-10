import { requireMember, errorResponse } from "@/lib/auth";
import { pollOpenJobs } from "@/lib/higgsfield";

export const maxDuration = 120;

/** Manual "Refresh status" — checks open jobs now instead of waiting for the webhook or cron. */
export async function POST() {
  try {
    await requireMember();
    return Response.json({ results: await pollOpenJobs(15) });
  } catch (e) {
    return errorResponse(e);
  }
}
