import { requireMember, errorResponse, HttpError } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { generateBriefs } from "@/lib/claude";
import { highPerformers, imagePathsFor, loadBrand, rejectionSummary, signPaths } from "@/lib/data";
import type { GenModel } from "@/lib/types";

export const maxDuration = 300;

/** Replaces one draft concept with a fresh one from the same batch settings. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireMember();
    const { id } = await ctx.params;
    const { instructions = "" } = await req.json().catch(() => ({}));
    const db = supabaseAdmin();
    const { data: c } = await db.from("concepts").select("*, batches(settings, reference_ids)").eq("id", id).single();
    if (!c) throw new HttpError(404, "Concept not found.");
    const { data: live } = await db.from("jobs").select("id").eq("concept_id", id).in("status", ["queued", "processing", "completed"]).limit(1);
    if (live?.length) throw new HttpError(409, "This concept has already been sent for generation.");

    const settings = (c.batches?.settings || {}) as Record<string, unknown>;
    const refIds: string[] = c.batches?.reference_ids || c.reference_ids || [];
    const brand = await loadBrand(db);
    const model = c.model_id ? ((await db.from("gen_models").select("*").eq("id", c.model_id).single()).data as GenModel | null) : null;
    const { data: assets } = refIds.length ? await db.from("assets").select("*").in("id", refIds) : { data: [] as never[] };
    const refs = await Promise.all((assets || []).map(async (a) => ({
      id: a.id, title: a.title, kind: a.kind, category: a.category, tags: a.tags || [], description: a.description || "",
      imageUrls: await signPaths(db, imagePathsFor(a, 3), 3600),
    })));
    const { data: siblings } = await db.from("concepts").select("title").eq("batch_id", c.batch_id);

    const r = await generateBriefs({
      brand, mode: c.mode, count: 1, durationS: c.duration_s || Number(settings.durationS) || 8,
      aspectRatio: c.aspect_ratio || "9:16", pillar: c.pillar, productVisibility: c.product_visibility || "Subtle",
      instructions: [settings.instructions, instructions].filter(Boolean).join(" ") as string, model, refs,
      rejectionSummary: await rejectionSummary(db), highPerformers: await highPerformers(db),
      avoidTitles: (siblings || []).map((s) => s.title),
    });
    const n = r.concepts[0];
    const { data: updated, error } = await db.from("concepts").update({
      status: "draft", title: n.title, rationale: n.rationale, pillar: n.pillar || c.pillar, visual: n.visual, hook: n.hook,
      shots: n.shots, camera: n.camera, lighting: n.lighting, environment: n.environment, on_screen_text: n.on_screen_text,
      caption: n.caption, audio: n.audio, prompt: n.prompt, negative_prompt: n.negative_prompt, duration_s: n.duration_s,
      reference_ids: n.reference_ids, version: (c.version || 1) + 1, updated_at: new Date().toISOString(),
    }).eq("id", id).select("*").single();
    if (error) throw error;
    return Response.json({ concept: updated });
  } catch (e) {
    return errorResponse(e);
  }
}
