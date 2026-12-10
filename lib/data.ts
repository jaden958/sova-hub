import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Brand } from "@/lib/types";

export async function loadBrand(db: SupabaseClient): Promise<Brand> {
  const { data, error } = await db.from("brand_profile").select("*").eq("id", 1).single();
  if (error || !data) throw new Error("Brand profile is missing. Run the database migration.");
  return { ...data, ai_rules: Array.isArray(data.ai_rules) ? data.ai_rules : [] } as Brand;
}

/** Short-lived signed URLs (default 2 hours) for private media — used for Claude and Higgsfield inputs. */
export async function signPaths(db: SupabaseClient, paths: string[], seconds = 7200) {
  const clean = paths.filter(Boolean);
  if (!clean.length) return [] as string[];
  const { data, error } = await db.storage.from("media").createSignedUrls(clean, seconds);
  if (error) throw error;
  return (data || []).map((d) => d.signedUrl).filter(Boolean) as string[];
}

/** Image paths that represent an asset for AI input: the image itself, or frames/thumbnail of a video. */
export function imagePathsFor(a: { kind: string; storage_path: string; mime: string | null; frame_paths: string[]; thumb_path: string | null }, max = 4) {
  if (a.kind === "image") return /image\/(jpeg|jpg|png|webp|gif)/.test(a.mime || "") ? [a.storage_path] : a.thumb_path ? [a.thumb_path] : [];
  const frames = a.frame_paths?.length ? a.frame_paths : a.thumb_path ? [a.thumb_path] : [];
  return frames.slice(0, max);
}

export async function rejectionSummary(db: SupabaseClient) {
  const { data } = await db.from("reels").select("reject_reasons, reject_note").eq("status", "rejected")
    .order("reviewed_at", { ascending: false }).limit(60);
  if (!data?.length) return "";
  const counts: Record<string, number> = {};
  data.forEach((r) => (r.reject_reasons || []).forEach((x: string) => (counts[x] = (counts[x] || 0) + 1)));
  const notes = data.map((r) => r.reject_note).filter(Boolean).slice(0, 10);
  return [
    ...Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, v]) => `- ${k}: ${v} rejections`),
    ...(notes.length ? ["Reviewer notes:", ...notes.map((n) => `- "${n}"`)] : []),
  ].join("\n");
}

export async function highPerformers(db: SupabaseClient) {
  const { data } = await db.from("performance").select("views, saves, period, reels(hook, caption, concepts(title, pillar, mode))")
    .order("views", { ascending: false, nullsFirst: false }).limit(8);
  const { data: flagged } = await db.from("assets").select("title, category, description").eq("high_performing", true).limit(8);
  const lines: string[] = [];
  (data || []).forEach((p) => {
    const reel = p.reels as unknown as { hook: string; concepts: { title: string; pillar: string; mode: string } | null } | null;
    if (reel && p.views != null) lines.push(`- "${reel.concepts?.title || "Untitled"}" (${reel.concepts?.pillar || "no pillar"}, ${reel.concepts?.mode || "original"}): ${p.views} views, ${p.saves ?? "?"} saves at ${p.period}. Hook: "${reel.hook}"`);
  });
  (flagged || []).forEach((a) => lines.push(`- Flagged high-performing: "${a.title}" (${a.category || "uncategorised"}) ${a.description ? "— " + a.description : ""}`));
  return lines.join("\n");
}
