import "server-only";
import crypto from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { Concept, GenModel, JobStatus } from "@/lib/types";

/**
 * Higgsfield API client — written against docs.higgsfield.ai (Dec 2026):
 *  - Base URL https://api.higgsfield.ai, model endpoint = POST /{endpoint}
 *  - Auth header: "Authorization: Key {id}:{secret}"
 *  - Idempotency-Key header on submit; webhook via ?hf_webhook=<url>
 *  - Status: GET /requests/{id}/status → queued | in_progress | completed | failed | nsfw | canceled
 *  - Completed video output at video.url; files deleted after 7 days, so we copy them to Supabase.
 *  - The API returns no cost, so costs here are your own estimates unless an admin records the real figure.
 */
const BASE = "https://api.higgsfield.ai";

function authHeader() {
  const id = process.env.HF_API_KEY_ID, secret = process.env.HF_API_KEY_SECRET;
  if (!id || !secret) throw new Error("Higgsfield is not configured: set HF_API_KEY_ID and HF_API_KEY_SECRET.");
  return `Key ${id}:${secret}`;
}

export function mapStatus(s: string): JobStatus {
  switch (s) {
    case "queued": return "queued";
    case "in_progress": return "processing";
    case "completed": return "completed";
    case "nsfw": return "nsfw";
    case "canceled": case "cancelled": return "cancelled";
    default: return "failed";
  }
}

/** Builds a request body containing only the fields this model accepts (some models reject unknown fields). */
export function buildBody(model: GenModel, concept: Pick<Concept, "prompt" | "negative_prompt" | "duration_s" | "aspect_ratio">, imageUrls: string[]) {
  const body: Record<string, unknown> = { ...(model.extra || {}) };
  body.prompt = concept.prompt;
  if (concept.duration_s) {
    const d = concept.duration_s;
    body.duration = model.durations.length && !model.durations.includes(d)
      ? model.durations.reduce((a, b) => (Math.abs(b - d) < Math.abs(a - d) ? b : a))
      : d;
  }
  if (model.aspect_ratios.length && concept.aspect_ratio && model.aspect_ratios.includes(concept.aspect_ratio)) {
    body.aspect_ratio = concept.aspect_ratio;
  }
  if (model.supports_negative && concept.negative_prompt) body.negative_prompt = concept.negative_prompt;
  if (model.kind === "reference") {
    if (!imageUrls.length) throw new Error(`${model.name} needs at least one reference image.`);
    body.image_urls = imageUrls.slice(0, 30);
  } else if (model.kind === "image") {
    if (!imageUrls.length) throw new Error(`${model.name} needs a reference image.`);
    body.image_url = imageUrls[0];
  }
  return body;
}

export async function submit(endpoint: string, body: Record<string, unknown>, idempotencyKey: string) {
  // Webhook only when the app is public and a signing secret is set; otherwise use Refresh status / the daily check.
  const webhook = process.env.APP_URL && !process.env.APP_URL.includes("localhost") && process.env.HF_WEBHOOK_SECRET
    ? `?hf_webhook=${encodeURIComponent(process.env.APP_URL.replace(/\/$/, "") + "/api/webhooks/higgsfield")}`
    : "";
  const res = await fetch(`${BASE}/${endpoint.replace(/^\//, "")}${webhook}`, {
    method: "POST",
    headers: { Authorization: authHeader(), "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Higgsfield rejected the request (${res.status}): ${json?.detail ? JSON.stringify(json.detail) : json?.error || res.statusText}`);
  return json as { request_id: string; status: string; status_url?: string };
}

export async function getStatus(requestId: string) {
  const res = await fetch(`${BASE}/requests/${encodeURIComponent(requestId)}/status`, {
    headers: { Authorization: authHeader() }, cache: "no-store",
  });
  if (!res.ok) throw new Error(`Status check failed (${res.status}).`);
  return res.json() as Promise<{ status: string; video?: { url: string }; error?: string; expires_at?: string }>;
}

export async function cancel(requestId: string) {
  const res = await fetch(`${BASE}/requests/${encodeURIComponent(requestId)}/cancel`, {
    method: "POST", headers: { Authorization: authHeader() },
  });
  return res.status === 202 || res.ok;
}

/** Verifies a Higgsfield webhook (Standard Webhooks scheme: HMAC-SHA256 over "{id}.{timestamp}.{body}"). */
export function verifyWebhook(raw: string, headers: Headers) {
  const secret = process.env.HF_WEBHOOK_SECRET;
  if (!secret) throw new Error("HF_WEBHOOK_SECRET is not set.");
  const id = headers.get("webhook-id"), ts = headers.get("webhook-timestamp"), sig = headers.get("webhook-signature");
  if (!id || !ts || !sig) return null;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return null;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = crypto.createHmac("sha256", key).update(`${id}.${ts}.${raw}`).digest();
  const ok = sig.split(" ").some((entry) => {
    const [ver, b64] = entry.split(",");
    if (ver !== "v1" || !b64) return false;
    const got = Buffer.from(b64, "base64");
    return got.length === expected.length && crypto.timingSafeEqual(got, expected);
  });
  return ok ? id : null;
}

/**
 * Applies a status update to a job. On completion, copies the video into Supabase Storage,
 * creates the AI asset and its review item. Safe to call more than once for the same job.
 */
export async function applyJobUpdate(requestId: string, update: { status: string; videoUrl?: string; error?: string; expiresAt?: string }) {
  const db = supabaseAdmin();
  const { data: job } = await db.from("jobs").select("*").eq("hf_request_id", requestId).single();
  if (!job) return { ok: false, reason: "unknown request" };
  if (job.output_asset_id) return { ok: true, reason: "already finished" };

  const status = mapStatus(update.status);
  if (status !== "completed") {
    await db.from("jobs").update({
      status, error: update.error ?? null, last_polled_at: new Date().toISOString(),
      ...(status === "failed" || status === "nsfw" || status === "cancelled" ? { completed_at: new Date().toISOString() } : {}),
    }).eq("id", job.id);
    if (status === "failed" || status === "nsfw") {
      await db.from("activity").insert({ message: "Generation failed", detail: update.error || (status === "nsfw" ? "Rejected by Higgsfield moderation" : "No reason given") });
    }
    return { ok: true, status };
  }
  if (!update.videoUrl) throw new Error("Completed without a video URL.");

  const { data: concept } = await db.from("concepts").select("*").eq("id", job.concept_id).single();
  const file = await fetch(update.videoUrl);
  if (!file.ok) throw new Error(`Could not download the finished video (${file.status}).`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const path = `generated/${job.id}.mp4`;
  const up = await db.storage.from("media").upload(path, bytes, { contentType: "video/mp4", upsert: true });
  if (up.error) throw up.error;

  const { data: asset, error: aErr } = await db.from("assets").insert({
    kind: "video", origin: "ai", title: concept?.title || "AI video", description: concept?.visual || "",
    category: null, storage_path: path, mime: "video/mp4", size_bytes: bytes.byteLength,
    duration_s: concept?.duration_s ?? null, source_asset_ids: concept?.reference_ids || [],
    concept_id: job.concept_id, job_id: job.id, collection: "AI generated", created_by: job.created_by,
  }).select("id").single();
  if (aErr) {
    if ((aErr as { code?: string }).code === "23505") return { ok: true, reason: "already finished" };
    throw aErr;
  }

  await db.from("reels").insert({
    asset_id: asset.id, concept_id: job.concept_id, job_id: job.id,
    caption: concept?.caption || "", hook: concept?.hook || "", suggested_audio: concept?.audio || "",
  });
  await db.from("jobs").update({
    status: "completed", output_asset_id: asset.id, completed_at: new Date().toISOString(),
    expires_at: update.expiresAt ?? null, last_polled_at: new Date().toISOString(),
  }).eq("id", job.id);
  await db.from("activity").insert({ message: "Video ready for review", detail: concept?.title || "" });
  return { ok: true, status };
}

/** Polls every job that is still queued or processing. Used by the cron and the Refresh button. */
export async function pollOpenJobs(limit = 25) {
  const db = supabaseAdmin();
  const { data: open } = await db.from("jobs").select("hf_request_id").in("status", ["queued", "processing"])
    .not("hf_request_id", "is", null).order("submitted_at").limit(limit);
  const results: { id: string; status?: string; error?: string }[] = [];
  for (const j of open || []) {
    try {
      const s = await getStatus(j.hf_request_id!);
      const r = await applyJobUpdate(j.hf_request_id!, { status: s.status, videoUrl: s.video?.url, error: s.error, expiresAt: s.expires_at });
      results.push({ id: j.hf_request_id!, status: String(r.status ?? r.reason) });
    } catch (e) {
      results.push({ id: j.hf_request_id!, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return results;
}
