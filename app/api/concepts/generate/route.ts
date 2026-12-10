import { z } from "zod";
import { requireMember, errorResponse, HttpError } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { generateBriefs } from "@/lib/claude";
import { highPerformers, imagePathsFor, loadBrand, rejectionSummary, signPaths } from "@/lib/data";
import type { GenModel } from "@/lib/types";

export const maxDuration = 300;

const Body = z.object({
  referenceIds: z.array(z.string().uuid()).max(12).default([]),
  mode: z.enum(["similar", "environment", "original", "experimental", "high"]),
  count: z.union([z.literal(3), z.literal(5), z.literal(10), z.literal(20)]),
  durationS: z.number().int().min(3).max(30),
  aspectRatio: z.string().default("9:16"),
  pillar: z.string().default(""),
  productVisibility: z.enum(["Hidden", "Subtle", "Featured"]).default("Subtle"),
  instructions: z.string().max(2000).default(""),
  modelId: z.string().uuid().nullable().default(null),
});

export async function POST(req: Request) {
  try {
    const { user } = await requireMember();
    const body = Body.parse(await req.json());
    if (!body.referenceIds.length && body.mode !== "original" && body.mode !== "experimental") {
      throw new HttpError(400, "Choose at least one reference for this mode.");
    }
    const db = supabaseAdmin();
    const brand = await loadBrand(db);
    const model = body.modelId ? ((await db.from("gen_models").select("*").eq("id", body.modelId).single()).data as GenModel | null) : null;

    const { data: assets } = body.referenceIds.length
      ? await db.from("assets").select("*").in("id", body.referenceIds)
      : { data: [] as never[] };
    const refs = await Promise.all((assets || []).map(async (a) => ({
      id: a.id, title: a.title, kind: a.kind, category: a.category, tags: a.tags || [], description: a.description || "",
      imageUrls: await signPaths(db, imagePathsFor(a, 4), 3600),
    })));

    // 20 concepts in one call is long; split into chunks of 10 so each call stays within limits.
    const chunks = body.count === 20 ? [10, 10] : [body.count];
    const all: Awaited<ReturnType<typeof generateBriefs>>["concepts"] = [];
    let analysis: unknown = null;
    const [rej, hp] = await Promise.all([rejectionSummary(db), highPerformers(db)]);
    for (const n of chunks) {
      const r = await generateBriefs({
        brand, mode: body.mode, count: n, durationS: body.durationS, aspectRatio: body.aspectRatio, pillar: body.pillar,
        productVisibility: body.productVisibility, instructions: body.instructions, model, refs,
        rejectionSummary: rej, highPerformers: hp, avoidTitles: all.map((c) => c.title),
      });
      analysis = analysis ?? r.analysis;
      all.push(...r.concepts);
    }

    const { data: batch, error: bErr } = await db.from("batches").insert({
      mode: body.mode, settings: body, reference_ids: body.referenceIds, analysis, created_by: user.id,
    }).select("id").single();
    if (bErr) throw bErr;

    const rows = all.map((c) => ({
      batch_id: batch.id, mode: body.mode, title: c.title, rationale: c.rationale, pillar: c.pillar || body.pillar,
      visual: c.visual, hook: c.hook, shots: c.shots, camera: c.camera, lighting: c.lighting, environment: c.environment,
      on_screen_text: c.on_screen_text, caption: c.caption, audio: c.audio, prompt: c.prompt,
      negative_prompt: c.negative_prompt, duration_s: c.duration_s, aspect_ratio: body.aspectRatio,
      product_visibility: body.productVisibility, model_id: body.modelId, reference_ids: c.reference_ids,
    }));
    const { data: concepts, error: cErr } = await db.from("concepts").insert(rows).select("*");
    if (cErr) throw cErr;
    await db.from("activity").insert({ message: `${concepts.length} concepts drafted`, detail: `${body.mode} · ${model?.name || "no model"}` });
    return Response.json({ batchId: batch.id, analysis, concepts });
  } catch (e) {
    if (e instanceof z.ZodError) return Response.json({ error: "Invalid settings." }, { status: 400 });
    return errorResponse(e);
  }
}
