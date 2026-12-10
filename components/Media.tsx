"use client";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { Asset } from "@/lib/types";

// Signed URLs for the private "media" bucket, cached for 50 minutes (URLs last 60).
const cache = new Map<string, { url: string; exp: number }>();
const pending = new Map<string, Promise<void>>();

async function signMany(paths: string[]) {
  const need = paths.filter((p) => p && !((cache.get(p)?.exp ?? 0) > Date.now()) && !pending.has(p));
  if (!need.length) return;
  const job = (async () => {
    const { data } = await supabaseBrowser().storage.from("media").createSignedUrls(need, 3600);
    (data || []).forEach((d) => { if (d.path && d.signedUrl) cache.set(d.path, { url: d.signedUrl, exp: Date.now() + 50 * 60_000 }); });
  })();
  need.forEach((p) => pending.set(p, job));
  try { await job; } finally { need.forEach((p) => pending.delete(p)); }
}

export function useSigned(paths: (string | null | undefined)[]) {
  const key = paths.filter(Boolean).join("|");
  const [, tick] = useState(0);
  useEffect(() => {
    const list = paths.filter(Boolean) as string[];
    if (!list.length) return;
    let live = true;
    Promise.all([signMany(list), ...list.map((p) => pending.get(p))]).then(() => live && tick((n) => n + 1));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return (p: string | null | undefined) => (p ? cache.get(p)?.url : undefined);
}

export async function signedUrl(path: string) {
  await signMany([path]);
  await pending.get(path);
  return cache.get(path)?.url;
}

/** Media tile: thumbnail by default, playable video when `play` is set. */
export function Media({ asset, ratio = "4/5", play = false, className = "" }: { asset?: Pick<Asset, "kind" | "origin" | "storage_path" | "thumb_path" | "title" | "duration_s"> | null; ratio?: string; play?: boolean; className?: string }) {
  const sign = useSigned(asset ? [asset.thumb_path, play || !asset.thumb_path ? asset.storage_path : null] : []);
  if (!asset) return <div className={`rounded-md bg-hover ${className}`} style={{ aspectRatio: ratio }} />;
  const thumb = sign(asset.thumb_path), src = sign(asset.storage_path);
  return (
    <div className={`relative overflow-hidden rounded-md bg-[#d9d3c7] ${className}`} style={{ aspectRatio: ratio }}>
      {asset.kind === "video" && (play || !thumb) && src ? (
        <video src={src} poster={thumb} controls={play} muted={!play} playsInline preload="metadata" className="absolute inset-0 size-full object-cover" />
      ) : thumb || src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={thumb || src} alt={asset.title} loading="lazy" className="absolute inset-0 size-full object-cover" />
      ) : (
        <div className="absolute inset-0 grain opacity-60" />
      )}
      {asset.kind === "video" && !play && (
        <span className="absolute left-2 bottom-2 rounded-full bg-black/55 px-2 py-0.5 text-[11.5px] text-white">▶ {asset.duration_s ? `0:${String(Math.round(asset.duration_s)).padStart(2, "0")}` : "Video"}</span>
      )}
      {asset.origin === "ai" && <span className="absolute right-2 bottom-2 rounded-full bg-olive/90 px-2 py-0.5 text-[11.5px] text-white">AI</span>}
    </div>
  );
}
