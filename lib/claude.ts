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

AI USAGE RULES (always follow)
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
- Hooks must earn attention in the first second without clickbait.`;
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
