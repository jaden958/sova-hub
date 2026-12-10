import { z } from "zod";
import { requireMember, errorResponse, HttpError } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { buildBody, submit } from "@/lib/higgsfield";
import { estimateCost, monthStartISO } from "@/lib/cost";
import { imagePathsFor, loadBrand, signPaths } from "@/lib/data";
import type { GenModel } from "@/lib/types";

export const maxDuration = 120;

const Body = z.object({
  conceptIds: z.array(z.string().uuid()).min(1).max(20),
  confirmed: z.literal(true),
  acknowledgeUnknownCost: z.boolean().default(false),
  batchLimit: z.number().positive().nullable().default(null),
});

/**
 * Sends approved concepts to Higgsfield. Paid action, so:
 * - requires explicit confirmation from the UI,
 * - checks batch and monthly budgets against your estimates,
 * - creates at most one live job per concept (database-enforced),
 * - never retries automatically.
 */
export async function POST(req: Request) {
  try {
    const { user } = await requireMember();
    const body = Body.parse(await req.json());
    const db = supabaseAdmin();
    const brand = await loadBrand(db);

    const { data: concepts } = await db.from("concepts").select("*").in("id", body.conceptIds);
    if (!concepts?.length) throw new HttpError(404, "No concepts found.");
    const notApproved = concepts.filter((c) => c.status !== "approved");
    if (notApproved.length) throw new HttpError(400, `Approve these first: ${notApproved.map((c) => c.title).join(", ")}`);
    const noModel = concepts.filter((c) => !c.model_id);
    if (noModel.length) throw new HttpError(400, `Choose a model for: ${noModel.map((c) => c.title).join(", ")}`);

    const { data: live } = await db.from("jobs").select("concept_id").in("concept_id", body.conceptIds).in("status", ["queued", "processing", "completed"]);
    const liveSet = new Set((live || []).map((j) => j.concept_id));
    const todo = concepts.filter((c) => !liveSet.has(c.id));
    if (!todo.length) throw new HttpError(409, "These concepts were already sent.");

    const modelIds = [...new Set(todo.map((c) => c.model_id as string))];
    const { data: models } = await db.from("gen_models").select("*").in("id", modelIds);
    const modelById = new Map((models as GenModel[]).map((m) => [m.id, m]));

    const est = todo.map((c) => estimateCost(modelById.get(c.model_id)!, c.duration_s));
    const unknown = est.some((v) => v == null);
    const total = est.reduce<number>((s, v) => s + (v ?? 0), 0);
    if (unknown && !body.acknowledgeUnknownCost) {
      return Response.json({ needsAck: true, error: "Some models have no price set, so the cost can't be estimated." }, { status: 409 });
    }
    const limit = body.batchLimit ?? brand.batch_limit;
    if (limit != null && total > Number(limit)) throw new HttpError(400, `Estimated ${total.toFixed(2)} is over the batch limit of ${Number(limit).toFixed(2)}.`);
    if (brand.monthly_budget != null) {
      const { data: month } = await db.from("jobs").select("est_cost, confirmed_cost, status").gte("submitted_at", monthStartISO());
      const spent = (month || []).filter((j) => !["failed", "nsfw", "cancelled"].includes(j.status))
        .reduce((s, j) => s + Number(j.confirmed_cost ?? j.est_cost ?? 0), 0);
      if (spent + total > Number(brand.monthly_budget)) {
        throw new HttpError(400, `This would take the month to ${(spent + total).toFixed(2)}, over the ${Number(brand.monthly_budget).toFixed(2)} budget.`);
      }
    }

    const results: { conceptId: string; ok: boolean; error?: string }[] = [];
    for (const [i, c] of todo.entries()) {
      const model = modelById.get(c.model_id)!;
      // Claim the concept first: the unique index rejects a second live job.
      const { data: job, error: jErr } = await db.from("jobs").insert({
        concept_id: c.id, model_id: model.id, status: "queued", est_cost: est[i], created_by: user.id,
      }).select("id").single();
      if (jErr) { results.push({ conceptId: c.id, ok: false, error: "Already submitted." }); continue; }
      try {
        let imageUrls: string[] = [];
        if (model.kind !== "text") {
          const { data: refs } = await db.from("assets").select("*").in("id", c.reference_ids || []);
          const paths = (refs || []).flatMap((a) => imagePathsFor(a, model.kind === "reference" ? 3 : 1));
          imageUrls = await signPaths(db, model.kind === "image" ? paths.slice(0, 1) : paths.slice(0, 30), 7200);
        }
        const reqBody = buildBody(model, c, imageUrls);
        const r = await submit(model.endpoint, reqBody, job.id);
        await db.from("jobs").update({ hf_request_id: r.request_id, request_body: reqBody, status: "queued" }).eq("id", job.id);
        results.push({ conceptId: c.id, ok: true });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        await db.from("jobs").update({ status: "failed", error: msg, completed_at: new Date().toISOString() }).eq("id", job.id);
        results.push({ conceptId: c.id, ok: false, error: msg });
      }
    }
    const ok = results.filter((r) => r.ok).length;
    await db.from("activity").insert({ message: `${ok} video${ok === 1 ? "" : "s"} sent to Higgsfield`, detail: unknown ? "Cost not estimated" : `Estimated ${brand.currency} ${total.toFixed(2)}` });
    return Response.json({ results });
  } catch (e) {
    if (e instanceof z.ZodError) return Response.json({ error: "Confirmation is required before sending." }, { status: 400 });
    return errorResponse(e);
  }
}
