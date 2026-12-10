import { requireMember, errorResponse, HttpError } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { recommend } from "@/lib/claude";
import { loadBrand } from "@/lib/data";

export const maxDuration = 120;

export async function POST() {
  try {
    await requireMember();
    const db = supabaseAdmin();
    const { data } = await db.from("reels")
      .select("id, hook, post_type, assets(title, origin), concepts(title, pillar, mode, model_id), performance(period, views, reach, avg_watch_s, likes, comments, shares, saves, follows)")
      .eq("publish_status", "published");
    const rows = (data || []).filter((r) => (r.performance as unknown[])?.length);
    if (!rows.length) throw new HttpError(400, "Enter results for at least one published reel first.");
    const { data: models } = await db.from("gen_models").select("id, name");
    const mName = new Map((models || []).map((m) => [m.id, m.name]));
    const table = rows.map((r) => {
      const a = r.assets as unknown as { title: string; origin: string } | null;
      const c = r.concepts as unknown as { title: string; pillar: string; mode: string; model_id: string | null } | null;
      const perf = (r.performance as unknown as Record<string, unknown>[]).map((p) =>
        `${p.period}: views ${p.views ?? "?"}, reach ${p.reach ?? "?"}, watch ${p.avg_watch_s ?? "?"}s, likes ${p.likes ?? "?"}, comments ${p.comments ?? "?"}, shares ${p.shares ?? "?"}, saves ${p.saves ?? "?"}, follows ${p.follows ?? "?"}`).join(" | ");
      return `- ${c?.title || a?.title || "Untitled"} [${a?.origin === "ai" ? "AI" : "original"}, ${r.post_type}, pillar ${c?.pillar || "—"}, mode ${c?.mode || "—"}, model ${c?.model_id ? mName.get(c.model_id) : "—"}] hook "${r.hook}" → ${perf}`;
    }).join("\n");
    return Response.json(await recommend(await loadBrand(db), table));
  } catch (e) {
    return errorResponse(e);
  }
}
