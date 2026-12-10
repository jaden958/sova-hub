import { requireMember, errorResponse, HttpError } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { cancel } from "@/lib/higgsfield";

/** Higgsfield only cancels jobs that are still queued (refunded if cancelled before processing starts). */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireMember();
    const { id } = await ctx.params;
    const db = supabaseAdmin();
    const { data: job } = await db.from("jobs").select("*").eq("id", id).single();
    if (!job) throw new HttpError(404, "Job not found.");
    if (job.status !== "queued" || !job.hf_request_id) throw new HttpError(409, "Only queued jobs can be cancelled.");
    const accepted = await cancel(job.hf_request_id);
    if (!accepted) throw new HttpError(409, "Higgsfield did not accept the cancellation; it may already be processing.");
    await db.from("jobs").update({ status: "cancelled", completed_at: new Date().toISOString() }).eq("id", id);
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
