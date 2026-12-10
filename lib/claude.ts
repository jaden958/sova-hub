import "server-only";
import { z } from "zod";
import type { Brand, GenModel } from "@/lib/types";
import { MODES } from "@/lib/types";

/**
 * Claude Messages API via fetch (https://docs.claude.com). Images are passed as URL sources
 * (short-lived signed Supabase URLs). Raw video is never sent: we send frames extracted at upload.
 */
const API = "https://api.anthropic.com/v1/messages";

type Block =
  | { type: "text"; text: string }
  | { type: "image"; source: { type: "url"; url: string } };

async function callTool<T>(opts: { system: string; content: Block[]; tool: { name: string; description: string; input_schema: object }; maxTokens?: number }): Promise<T> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("Claude is not configured: set ANTHROPIC_API_KEY.");
  const res = await fetch(API, {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
      max_tokens: opts.maxTokens ?? 16000,
      system: opts.system,
      messages: [{ role: "user", content: [...opts.content, { type: "text", text: `Respond only by calling the ${opts.tool.name} tool, with every required field filled in.` }] }],
      tools: [opts.tool],
      // Some models reject forced tool use ("tool"/"any"), so let the model choose and instruct it to call the tool.
      tool_choice: { type: "auto" },
    }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`Claude request failed (${res.status}): ${json?.error?.message || res.statusText}`);
  const use = (json.content || []).find((c: { type: string; name?: string }) => c.type === "tool_use" && c.name === opts.tool.name);
  if (!use) throw new Error(json.stop_reason === "max_tokens" ? "Claude ran out of room. Ask for fewer concepts." : "Claude answered without using the brief format. Try again.");
  return use.input as T;
}

// ───────────── Creative briefs ─────────────
const BriefZ = z.object({
  title: z.string().min(1),
  rationale: z.string().default(""),
  pillar: z.string().default(""),
  visual: z.string().default(""),
  hook: z.string().default(""),
  shots: z.string().default(""),
  camera: z.string().default(""),
  lighting: z.string().default(""),
  environment: z.string().default(""),
  duration_s: z.number().int().positive().optional(),
  prompt: z.string().min(1),
  negative_prompt: z.string().default(""),
  reference_ids: z.array(z.string()).default([]),
  on_screen_text: z.string().default(""),
  caption: z.string().default(""),
  audio: z.string().default(""),
});
export type Brief = z.infer<typeof BriefZ>;

const AnalysisZ = z.object({
  aesthetic: z.string().default(""), lighting: z.string().default(""), colour: z.string().default(""),
  composition: z.string().default(""), subject: z.string().default(""), camera: z.string().default(""),
  tone: z.string().default(""), concept: z.string().default(""), product_integration: z.string().default(""),
  variations: z.string().default(""),
}).partial();

const ResultZ = z.object({ analysis: AnalysisZ.optional(), concepts: z.array(BriefZ).min(1) });

const briefProps = {
  title: { type: "string", description: "Short concept title" },
  rationale: { type: "string", description: "Why this works for SOVA, citing the references or results it builds on" },
  pillar: { type: "string" },
  visual: { type: "string", description: "What the viewer sees, start to finish" },
  hook: { type: "string", description: "Opening line or visual hook for the first 1-2 seconds" },
  shots: { type: "string", description: "Numbered shot list" },
  camera: { type: "string", description: "Camera movement" },
  lighting: { type: "string" },
  environment: { type: "string" },
  duration_s: { type: "integer" },
  prompt: { type: "string", description: "Generation prompt for the video model: concrete, visual, cinematic; include film grain/editorial cues; no brand names or text rendering" },
  negative_prompt: { type: "string", description: "Things to avoid (only used if the model supports it)" },
  reference_ids: { type: "array", items: { type: "string" }, description: "IDs of the provided references this concept should be generated from" },
  on_screen_text: { type: "string", description: "Short overlay text, or empty" },
  caption: { type: "string", description: "Instagram caption in SOVA's voice; no hard selling" },
  audio: { type: "string", description: "Audio direction" },
};

const BRIEF_TOOL = {
  name: "submit_creative_briefs",
  description: "Submit the reference analysis and the creative briefs.",
  input_schema: {
    type: "object",
    properties: {
      analysis: {
        type: "object",
        properties: Object.fromEntries(["aesthetic", "lighting", "colour", "composition", "subject", "camera", "tone", "concept", "product_integration", "variations"].map((k) => [k, { type: "string" }])),
      },
      concepts: { type: "array", items: { type: "object", properties: briefProps, required: ["title", "prompt", "hook", "caption"] } },
    },
    required: ["concepts"],
  },
};

export type RefInput = { id: string; title: string; kind: string; category: string | null; tags: string[]; description: string; imageUrls: string[] };

export type BriefRequest = {
  brand: Brand;
  mode: string;
  count: number;
  durationS: number;
  aspectRatio: string;
  pillar: string;
  productVisibility: string;
  instructions: string;
  model: GenModel | null;
  refs: RefInput[];
  rejectionSummary: string;
  highPerformers: string;
  avoidTitles?: string[];
};

function systemPrompt(brand: Brand) {
  const rules = brand.ai_rules.filter((r) => r.on).map((r) => `- ${r.text}`).join("\n");
  return `You are SOVA's Executive Creative Director. SOVA is a luxury home fragrance brand that sells soy candles. Every video exists to sell the candle. You write briefs for short vertical Instagram Trial Reels that are generated with AI video models and then reviewed by people.

BRAND PROFILE
Description: ${brand.description}
Creative direction: ${brand.direction}
Target audience: ${brand.audience}
Tone of voice: ${brand.tone}
Content pillars: ${brand.pillars.join(", ")}
Brand colours: ${brand.colours.join(", ")}
Fragrances:
${brand.fragrances}
Restrictions: ${brand.restrictions}

${brand.guide ? `BRAND GUIDE (authoritative for voice, words, fragrance storytelling and visual look)
${brand.guide}

` : ""}AI USAGE RULES (always follow)
${rules || "- None set"}

PRINCIPLES
- Every concept features a SOVA candle, visible within the first two seconds and present for most of the video. The lifestyle, setting and light exist to frame the candle and make people want it.
- Describe the candle precisely in every prompt (vessel, label, wooden wick, flame) and base it on the product photos among the references when there are any, so the model reproduces the real product rather than inventing one.
- Prefer shots that are easy for video models to keep consistent: the candle jar mostly still, with movement coming from light, flame, steam, fabric or a clear camera move.
- A lit flame must visibly live: write that it flickers, sways and occasionally bends in a soft draft, with its glow pulsing on the wax, label and nearby surfaces. Never call the flame "stable", "steady" or "still"; video models read those words as a frozen flame.
- Frame for a vertical phone screen: candle large and in the lower-middle third, with a surface or scene filling the bottom of the frame and no large empty black areas.
- Draw inspiration from references without copying them shot for shot.
- Avoid generic AI aesthetics: no glossy CGI look, no surreal morphing, no over-saturated colour, no text rendered inside the video.
- Write prompts the video model can actually achieve in one continuous shot or a few simple beats.
- Hooks must earn attention in the first second without clickbait.
- Never use em dashes in any copy, hook or caption.
- The team's standing decision overrides the guide where they differ: every video features a SOVA candle.`;
}

export async function generateBriefs(req: BriefRequest) {
  const mode = MODES.find((m) => m.id === req.mode);
  const content: Block[] = [];
  let imageCount = 0;
  req.refs.forEach((r, i) => {
    content.push({ type: "text", text: `Reference ${i + 1} — id ${r.id}\nTitle: ${r.title}\nType: ${r.kind}${r.category ? `, ${r.category}` : ""}\nTags: ${r.tags.join(", ") || "none"}\nNotes: ${r.description || "none"}${r.kind === "video" ? "\n(The images below are frames from this video, in order.)" : ""}` });
    for (const url of r.imageUrls) {
      if (imageCount >= 20) break;
      content.push({ type: "image", source: { type: "url", url } });
      imageCount++;
    }
  });

  const modelNote = req.model
    ? `Target video model: ${req.model.name} (${req.model.kind === "reference" ? "uses reference images" : req.model.kind === "image" ? "animates one reference image" : "prompt only"}; durations ${req.model.durations.join("/") || "flexible"}s; ${req.model.supports_negative ? "supports" : "does not support"} negative prompts${req.model.aspect_ratios.length ? "" : "; no aspect-ratio control, so frame for the reference image"}).`
    : "No video model chosen yet.";

  content.push({
    type: "text",
    text: `TASK
Mode: ${mode?.label ?? req.mode} — ${mode?.help ?? ""}
Write exactly ${req.count} distinct concepts.
Duration: ${req.durationS}s. Aspect ratio: ${req.aspectRatio}. Preferred pillar: ${req.pillar || "any"}. Product visibility: ${req.productVisibility}.
${modelNote}
${req.refs.length ? "First analyse the references (aesthetic, lighting, colour grading, composition, subject, camera movement where inferable, emotional tone, concept, product integration, possible variations). For each concept, list the reference ids it should be generated from." : "There are no references: build from the brand profile alone and leave reference_ids empty."}
${req.instructions ? `Creative instructions from the team: ${req.instructions}` : ""}

WHAT REVIEWERS REJECTED BEFORE (avoid repeating)
${req.rejectionSummary || "No rejections yet."}

WHAT PERFORMED WELL
${req.highPerformers || "No performance data yet."}
${req.avoidTitles?.length ? `\nDo not repeat these existing concepts: ${req.avoidTitles.join("; ")}` : ""}

Submit with the submit_creative_briefs tool.`,
  });

  const raw = await callTool<unknown>({ system: systemPrompt(req.brand), content, tool: BRIEF_TOOL });
  const parsed = ResultZ.safeParse(raw);
  if (!parsed.success) throw new Error("Claude's briefs did not match the expected format. Try again.");
  const allowed = new Set(req.refs.map((r) => r.id));
  return {
    analysis: parsed.data.analysis ?? null,
    concepts: parsed.data.concepts.slice(0, req.count).map((c) => ({
      ...c,
      duration_s: c.duration_s ?? req.durationS,
      reference_ids: c.reference_ids.filter((id) => allowed.has(id)).length
        ? c.reference_ids.filter((id) => allowed.has(id))
        : req.refs.slice(0, 3).map((r) => r.id),
    })),
  };
}

// ───────────── Performance recommendations ─────────────
const RECO_TOOL = {
  name: "submit_recommendations",
  description: "Submit creative recommendations based on performance data.",
  input_schema: {
    type: "object",
    properties: {
      summary: { type: "string", description: "Two or three sentences on what the data shows" },
      recommendations: {
        type: "array",
        items: { type: "object", properties: { title: { type: "string" }, why: { type: "string" }, try_next: { type: "string" } }, required: ["title", "why", "try_next"] },
      },
      caveats: { type: "string", description: "Limits of the data (sample size, missing windows)" },
    },
    required: ["summary", "recommendations"],
  },
};

export async function recommend(brand: Brand, table: string) {
  return callTool<{ summary: string; recommendations: { title: string; why: string; try_next: string }[]; caveats?: string }>({
    system: systemPrompt(brand),
    content: [{ type: "text", text: `Here are SOVA's Instagram results, entered by hand. Each row is one reel.\n\n${table}\n\nRecommend 3–5 creative directions for the next batches. Be specific about hooks, pillars, environments and modes. Say plainly when the sample is too small to conclude anything.` }],
    tool: RECO_TOOL,
    maxTokens: 4000,
  });
}

// ───────────── Variations: edit plans from real footage ─────────────
/** Claude sometimes returns nested arrays/objects as JSON strings; accept both. */
const json = <T extends z.ZodTypeAny>(schema: T) => z.preprocess((v) => {
  if (typeof v !== "string") return v;
  try { return JSON.parse(v); } catch { return v; }
}, schema);
const num = (fallback: number) => z.coerce.number().catch(fallback);

const OverlayZ = z.object({
  text: z.string().min(1),
  start: num(0),
  end: num(2.5),
  position: z.enum(["top", "center", "lower"]).catch("top"),
  style: z.enum(["hook", "label", "cta"]).catch("hook"),
});
const SegmentZ = z.object({ asset_id: z.string(), start: num(0), end: num(3), speed: num(1) });
/** Keeps the valid items of a list and drops the rest, instead of failing the whole plan. */
const lenient = <T extends z.ZodTypeAny>(item: T) => json(z.array(z.unknown()).catch([])).transform((list) =>
  list.map((x) => item.safeParse(typeof x === "string" ? (() => { try { return JSON.parse(x); } catch { return x; } })() : x))
    .filter((r) => r.success).map((r) => r.data as z.infer<T>));

const VariationZ = z.object({
  title: z.string().min(1),
  hypothesis: z.string().catch(""),
  variable: z.string().catch("hook"),
  test_group: z.coerce.string().catch("A"),
  hook: z.string().catch(""),
  caption: z.string().catch(""),
  audio_note: z.string().catch(""),
  segments: lenient(SegmentZ),
  crop: json(z.object({ zoom: num(1), x: num(0.5), y: num(0.5) })).catch({ zoom: 1, x: 0.5, y: 0.5 }),
  grade: z.enum(["none", "warm", "cool", "contrast", "matte", "bright"]).catch("none"),
  overlays: lenient(OverlayZ),
});
const VariationsResultZ = z.object({ summary: z.string().catch(""), variations: lenient(VariationZ) });

const VARIATION_TOOL = {
  name: "submit_edit_plans",
  description: "Submit edit plans that turn SOVA's real footage into Trial Reel test variations.",
  input_schema: {
    type: "object",
    properties: {
      summary: { type: "string", description: "Two or three sentences: what the footage offers and how the test plan is structured" },
      variations: {
        type: "array",
        items: {
          type: "object",
          properties: {
            title: { type: "string", description: "Short name, e.g. 'Hotel hook, label open'" },
            hypothesis: { type: "string", description: "What this version tests and why it might win" },
            variable: { type: "string", enum: ["hook", "cut", "length", "crop", "speed", "grade", "combine"], description: "The ONE thing this version changes against the others in its test group" },
            test_group: { type: "string", description: "Group label (A, B, C…). Versions in a group differ in one variable only and are posted against each other" },
            hook: { type: "string", description: "The opening on-screen hook text (also overlays[0] when there is text)" },
            caption: { type: "string", description: "Instagram caption in SOVA's voice per the brand guide: short, no emoji, no em dashes, at most 3 hashtags and only when genuinely useful" },
            audio_note: { type: "string", description: "Audio direction for posting: a mood or type of trending sound to pick in Instagram. Never name copyrighted songs as if licensed" },
            segments: {
              type: "array",
              description: "Clips in playback order, cut from the source videos by time in seconds",
              items: {
                type: "object",
                properties: {
                  asset_id: { type: "string" },
                  start: { type: "number" },
                  end: { type: "number" },
                  speed: { type: "number", description: "1 = normal, 0.5 = half-speed slow motion, 1.5 = faster" },
                },
                required: ["asset_id", "start", "end", "speed"],
              },
            },
            crop: {
              type: "object",
              description: "Zoom into the frame. zoom 1 = full frame, up to 1.6. x/y = focus point (0–1) to keep centred, e.g. on the candle",
              properties: { zoom: { type: "number" }, x: { type: "number" }, y: { type: "number" } },
              required: ["zoom", "x", "y"],
            },
            grade: { type: "string", enum: ["none", "warm", "cool", "contrast", "matte", "bright"] },
            overlays: {
              type: "array",
              description: "On-screen text, timed in seconds of the FINAL edit",
              items: {
                type: "object",
                properties: {
                  text: { type: "string" },
                  start: { type: "number" },
                  end: { type: "number" },
                  position: { type: "string", enum: ["top", "center", "lower"] },
                  style: { type: "string", enum: ["hook", "label", "cta"] },
                },
                required: ["text", "start", "end", "position", "style"],
              },
            },
          },
          required: ["title", "hypothesis", "variable", "test_group", "hook", "caption", "audio_note", "segments", "crop", "grade", "overlays"],
        },
      },
    },
    required: ["summary", "variations"],
  },
};

export type VariationSource = { id: string; title: string; duration: number; notes: string; frames: { t: number; url: string }[] };

export async function generateVariations(req: {
  brand: Brand;
  goal: string;
  count: number;
  variables: string[];
  targetLength: number;
  approach: "explore" | "controlled";
  instructions: string;
  sources: VariationSource[];
  rejectionSummary: string;
  highPerformers: string;
}) {
  const content: Block[] = [];
  for (const s of req.sources) {
    content.push({ type: "text", text: `SOURCE VIDEO — id ${s.id}\nTitle: ${s.title}\nLength: ${s.duration.toFixed(1)}s\nNotes: ${s.notes || "none"}\nThe frames below are from this video at the times shown.` });
    for (const f of s.frames) {
      content.push({ type: "text", text: `t = ${f.t.toFixed(1)}s` });
      content.push({ type: "image", source: { type: "url", url: f.url } });
    }
  }
  content.push({
    type: "text",
    text: `TASK
Plan ${req.count} Instagram Trial Reel variations made ONLY by editing the real footage above. No new footage and no AI-generated video.
Goal from the team: ${req.goal || "Find the hook and edit that earns the most views, saves and follows."}
Variables the team wants tested: ${req.variables.join(", ") || "any"}.
Target length: about ${req.targetLength}s per version (Trial Reels: shorter usually wins; never over 30s).
${req.instructions ? `Creative instructions: ${req.instructions}` : ""}

${req.approach === "controlled"
  ? `APPROACH: CONTROLLED TEST
- Organise versions into test groups. Within a group, versions share everything except ONE variable, so results are comparable. Say which in "variable".
- Use more than one group when there are enough versions, each testing a different variable the team chose.`
  : `APPROACH: EXPLORE — every version must feel like a different reel
- Each version needs its own hook text, its own opening shot and its own story or rhythm. No two versions may share a hook, opening clip or caption.
- Vary across versions: pace (fast 0.6–1.2s cuts against slow lingering shots), structure (reveal, ritual, mood montage, product hero, ASMR close-ups), length, crop and colour.
- Give each version its own test_group letter (A, B, C…) and set "variable" to the main thing that makes it different.`}

EDITING
- ONE FRAGRANCE PER REEL. Work out each source's fragrance from its title and label. Never put two different candles or fragrances in one version, unless the team's goal explicitly asks for a collection reel.
- Every cut must earn its place in a simple story: an opening that stops the scroll, a ritual or moment, and a payoff (lit flame, label, the room). No filler shots and no clip added just for variety.
- Build each version from 3–6 cuts, each 0.8–3s, that jump between genuinely different moments or angles. Do not split one continuous take into back-to-back pieces; consecutive cuts from the same video must skip at least 1s of footage or reorder moments.
- Combine different videos only when they show the same fragrance. With one source per fragrance, make the versions differ through which moments you choose, their order, pace, crop and colour.
- The SOVA candle must be visible in the first 1.5 seconds of every version, and the label legible at some point.
- Cut segments only from times you can see in the frames. Keep each segment between 0.8s and the source length. Prefer moments where the label is sharp and the flame is moving.
- On-screen text is minimal: one hook at the start (at most 8 words, shown from 0s for about 2–3s) and, at most, one short closing line in the last 2s. Some versions may have no text at all. Do not add fragrance-name labels or captions as overlays mid-video.
- Place text in Instagram's safe zones: "top" sits below the top bar, "lower" sits above the caption area. Never cover the label.
- Overlay times are in seconds of the finished edit (after speed changes) and must end before the edit ends.
- Colour: keep the footage as shot (grade "none") by default; the team prefers the original colour. Use another grade only in a version whose variable is "grade", and then keep it subtle.
- Use crop zoom to make a small candle fill more of a vertical phone screen; centre x/y on the candle.
- Speed: 0.5 for a slow, luxurious flame or pour; avoid speeding up flames.
- Captions: one to three short sentences in the brand guide's voice that describe the moment shown, like the guide's example captions. Mention the fragrance only once, as a natural sign-off such as "Mahogany Teakwood by SOVA.", and only the fragrance actually shown. No hard sell, no emoji, at most 3 hashtags.
- Hooks and captions must not reuse the guide's example lines word for word every time; write fresh lines in the same voice.

WHAT REVIEWERS REJECTED BEFORE
${req.rejectionSummary || "No rejections yet."}

WHAT PERFORMED WELL
${req.highPerformers || "No performance data yet."}

Submit with the submit_edit_plans tool.`,
  });

  const raw = await callTool<unknown>({ system: systemPrompt(req.brand), content, tool: VARIATION_TOOL });
  const parsed = VariationsResultZ.safeParse(raw);
  if (!parsed.success || !parsed.data.variations.length) {
    console.error("Unusable edit plans from Claude", JSON.stringify(raw).slice(0, 4000), parsed.success ? "" : JSON.stringify(parsed.error.issues).slice(0, 2000));
    throw new Error("Claude's edit plans did not match the expected format. Try again.");
  }

  const byId = new Map(req.sources.map((s) => [s.id, s]));
  const variations = parsed.data.variations.slice(0, req.count).map((v) => {
    const segments = v.segments
      .filter((s) => byId.has(s.asset_id))
      .map((s) => {
        const dur = byId.get(s.asset_id)!.duration;
        s = { ...s, speed: Math.min(2, Math.max(0.25, s.speed || 1)) };
        const start = Math.min(Math.max(0, s.start), Math.max(0, dur - 0.5));
        const end = Math.min(dur, Math.max(start + 0.5, s.end));
        return { ...s, start: +start.toFixed(2), end: +end.toFixed(2) };
      });
    if (!segments.length) {
      const first = req.sources[0];
      segments.push({ asset_id: first.id, start: 0, end: +Math.min(first.duration, req.targetLength).toFixed(2), speed: 1 });
    }
    // Merge back-to-back pieces of the same take: they look like one shot, not a cut.
    for (let i = segments.length - 1; i > 0; i--) {
      const a = segments[i - 1], b = segments[i];
      if (a.asset_id === b.asset_id && a.speed === b.speed && Math.abs(b.start - a.end) < 0.3) {
        segments.splice(i - 1, 2, { ...a, end: b.end });
      }
    }
    const total = segments.reduce((t, s) => t + (s.end - s.start) / s.speed, 0);
    const overlays = v.overlays
      .map((o) => ({ ...o, start: Math.max(0, Math.min(o.start, total - 0.3)), end: Math.min(total, Math.max(o.start + 0.5, o.end)) }))
      .filter((o) => o.end > o.start);
    const crop = { zoom: Math.min(1.6, Math.max(1, v.crop.zoom || 1)), x: Math.min(1, Math.max(0, v.crop.x)), y: Math.min(1, Math.max(0, v.crop.y)) };
    return { ...v, segments, overlays, crop };
  });
  return { summary: parsed.data.summary, variations };
}
