import { supabaseAdmin } from "@/lib/supabase/admin";
import { applyJobUpdate, verifyWebhook } from "@/lib/higgsfield";

export const maxDuration = 120;

/** Higgsfield completion webhook. Verifies the signature on the raw body, dedupes by webhook-id. */
export async function POST(req: Request) {
  const raw = await req.text();
  let eventId: string | null;
  try {
    eventId = verifyWebhook(raw, req.headers);
  } catch (e) {
    console.error(e);
    return new Response("Webhook not configured", { status: 500 });
  }
  if (!eventId) return new Response("Invalid signature", { status: 401 });

  const db = supabaseAdmin();
  const { error: dup } = await db.from("webhook_events").insert({ id: eventId });
  if (dup) return new Response("Already processed", { status: 200 });

  try {
    const evt = JSON.parse(raw) as { request_id: string; status: string; error?: string; expires_at?: string; payload?: { video?: { url: string } } | null };
    await applyJobUpdate(evt.request_id, {
      status: evt.status, videoUrl: evt.payload?.video?.url, error: evt.error ?? undefined, expiresAt: evt.expires_at,
    });
    return new Response("ok", { status: 200 });
  } catch (e) {
    console.error(e);
    // Let Higgsfield retry: forget this event id so the retry is processed.
    await db.from("webhook_events").delete().eq("id", eventId);
    return new Response("Processing failed", { status: 500 });
  }
}
