import { z } from "zod";
import { requireMember, errorResponse, HttpError } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { generateVariations, type VariationSource } from "@/lib/claude";
import { highPerformers, loadBrand, rejectionSummary } from "@/lib/data";

export const maxDuration = 300;

const Body = z.object({
  sourceIds: z.array(z.string().uuid()).min(1).max(6),
  goal: z.string().max(1000).default(""),
  count: z.union([z.literal(3), z.literal(5), z.literal(8), z.literal(10)]),
  variables: z.array(z.string()).default([]),
  targetLength: z.number().int().min(4).max(30).default(8),
  instructions: z.string().max(2000).default(""),
  approach: z.enum(["explore", "controlled"]).default("explore"),
});

const MAX_IMAGES = 48;

/** Evenly pick n items, always keeping the first and last. */
function spread<T>(list: T[], n: number) {
  if (list.length <= n) return list;
  return Array.from({ length: n }, (_, i) => list[Math.round((i * (list.length - 1)) / (n - 1))]);
}

export async function POST(req: Request) {
  try {
    const { user } = await requireMember();
    const body = Body.parse(await req.json());
    const db = supabaseAdmin();

    const { data: rows } = await db.from("assets").select("*").in("id", body.sourceIds).eq("kind", "video");
    const assets = (rows || []).sort((a, b) => body.sourceIds.indexOf(a.id) - body.sourceIds.indexOf(b.id));
    if (!assets.length) throw new HttpError(400, "Choose at least one video.");

    const perVideo = Math.max(4, Math.floor(MAX_IMAGES / assets.length));
    const sources: VariationSource[] = [];
    for (const a of assets) {
      const duration = Number(a.duration_s) || 0;
      let frames: { t: number; path: string }[] = Array.isArray(a.timeline) && a.timeline.length
        ? a.timeline
        : (a.frame_paths || []).map((p: string, i: number) => ({ t: duration * [0.15, 0.5, 0.85][i], path: p }));
      frames = spread(frames, perVideo);
      const { data: signed } = await db.storage.from("media").createSignedUrls(frames.map((f) => f.path), 3600);
      sources.push({
        id: a.id, title: a.title, duration, notes: [a.description, (a.tags || []).join(", ")].filter(Boolean).join(" · "),
        frames: frames.map((f, i) => ({ t: f.t, url: signed?.[i]?.signedUrl || "" })).filter((f) => f.url),
      });
    }

    const brand = await loadBrand(db);
    const result = await generateVariations({
      brand, goal: body.goal, count: body.count, variables: body.variables, targetLength: body.targetLength, approach: body.approach,
      instructions: body.instructions, sources,
      rejectionSummary: await rejectionSummary(db), highPerformers: await highPerformers(db),
    });

    const { data: batch, error: bErr } = await db.from("variation_batches").insert({
      goal: body.goal, source_ids: assets.map((a) => a.id), summary: result.summary, created_by: user.id,
      settings: { count: body.count, variables: body.variables, targetLength: body.targetLength, approach: body.approach, instructions: body.instructions },
    }).select("id").single();
    if (bErr) throw bErr;

    const { data: inserted, error } = await db.from("variations").insert(result.variations.map((v) => ({
      batch_id: batch.id, title: v.title, hypothesis: v.hypothesis, variable: v.variable, test_group: v.test_group,
      hook: v.hook, caption: v.caption, audio_note: v.audio_note,
      spec: { segments: v.segments, crop: v.crop, grade: v.grade, overlays: v.overlays },
    }))).select("*");
    if (error) throw error;

    await db.from("activity").insert({ message: `${inserted?.length ?? 0} edit plans drafted`, detail: body.goal || "Variations" });
    return Response.json({ summary: result.summary, variations: inserted });
  } catch (e) {
    return errorResponse(e);
  }
}
