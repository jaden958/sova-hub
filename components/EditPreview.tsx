"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSigned } from "@/components/Media";
import { GRADES, specDuration, type EditSpec, type Overlay } from "@/lib/types";

type Source = { id: string; storage_path: string; thumb_path: string | null };

// Vertical positions sit inside Instagram Reels' safe zone (clear of the top bar and the caption area).
const POS: Record<Overlay["position"], string> = { top: "16%", center: "44%", lower: "64%" };

export function OverlayText({ o, width }: { o: Overlay; width: number }) {
  const base = width / 1080; // scale from a 1080px-wide frame
  if (o.style === "cta") {
    return (
      <span style={{ fontFamily: "var(--font-poppins)", fontWeight: 600, fontSize: 40 * base, padding: `${14 * base}px ${30 * base}px`, borderRadius: 999, background: "#f6f5f0", color: "#141414" }}>
        {o.text}
      </span>
    );
  }
  if (o.style === "label") {
    return (
      <span style={{ fontFamily: "var(--font-poppins)", fontWeight: 400, fontSize: 34 * base, letterSpacing: "0.22em", textTransform: "uppercase", color: "#f6f5f0", textShadow: "0 1px 12px rgba(0,0,0,.55)" }}>
        {o.text}
      </span>
    );
  }
  return (
    <span style={{ fontFamily: "var(--font-poppins)", fontWeight: 600, fontSize: 62 * base, lineHeight: 1.18, color: "#ffffff", textShadow: "0 2px 18px rgba(0,0,0,.6)", textWrap: "balance" as never }}>
      {o.text}
    </span>
  );
}

/** Plays an edit plan in the browser: segments in order, crop, grade and timed text. A preview, not a render. */
export default function EditPreview({ spec, sources }: { spec: EditSpec; sources: Source[] }) {
  const byId = useMemo(() => new Map(sources.map((s) => [s.id, s])), [sources]);
  const sign = useSigned(spec.segments.flatMap((s) => [byId.get(s.asset_id)?.storage_path, byId.get(s.asset_id)?.thumb_path]));
  // One video element per cut, each parked at its start time, so cuts are instant instead of seeking mid-play.
  const refs = useRef<(HTMLVideoElement | null)[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(270);
  const [state, setState] = useState<"idle" | "loading" | "playing">("idle");
  const [seg, setSeg] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const total = specDuration(spec);
  const offsets = useMemo(() => {
    let t = 0;
    return spec.segments.map((s) => { const o = t; t += (s.end - s.start) / (s.speed || 1); return o; });
  }, [spec.segments]);

  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);

  const park = (v: HTMLVideoElement, t: number) => new Promise<void>((res) => {
    const done = () => { v.removeEventListener("seeked", done); res(); };
    v.addEventListener("seeked", done);
    v.currentTime = t;
    setTimeout(done, 4000);
  });

  async function begin() {
    setState("loading");
    await Promise.all(spec.segments.map((s, i) => {
      const v = refs.current[i];
      if (!v) return Promise.resolve();
      v.pause(); v.playbackRate = s.speed || 1;
      return v.readyState >= 1 ? park(v, s.start) : new Promise<void>((res) => { v.onloadedmetadata = () => park(v, s.start).then(res); v.load(); });
    }));
    setSeg(0); setElapsed(0); setState("playing");
  }

  useEffect(() => {
    if (state !== "playing") { refs.current.forEach((v) => v?.pause()); return; }
    const s = spec.segments[seg];
    const v = refs.current[seg];
    if (!s || !v) return;
    v.playbackRate = s.speed || 1;
    v.play().catch(() => setState("idle"));
    let raf = 0;
    const tick = () => {
      setElapsed(offsets[seg] + Math.max(0, v.currentTime - s.start) / (s.speed || 1));
      if (v.currentTime >= s.end - 0.04 || v.ended) {
        v.pause();
        park(v, s.start); // re-park for the next loop
        const next = seg + 1;
        if (next < spec.segments.length) setSeg(next);
        else { setSeg(0); setElapsed(0); setState("idle"); }
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, seg, spec]);

  const grade = GRADES.find((g) => g.id === spec.grade)?.css || "none";
  const { zoom = 1, x = 0.5, y = 0.5 } = spec.crop || {};
  const firstThumb = sign(byId.get(spec.segments[0]?.asset_id)?.thumb_path);
  const now = state === "playing" ? elapsed : 0.1;

  return (
    <div className="relative">
      <div ref={box} className="relative overflow-hidden rounded-lg bg-black" style={{ aspectRatio: "9/16" }}>
        {spec.segments.map((s, i) => (
          <video key={`${i}-${s.asset_id}`} ref={(el) => { refs.current[i] = el; }} src={sign(byId.get(s.asset_id)?.storage_path)}
            poster={i === 0 ? firstThumb : undefined} muted playsInline preload={i === 0 ? "metadata" : "none"}
            className="absolute inset-0 size-full object-cover"
            style={{ opacity: i === seg || (state !== "playing" && i === 0) ? 1 : 0, transform: `scale(${zoom})`, transformOrigin: `${x * 100}% ${y * 100}%`, filter: grade }} />
        ))}
        {spec.overlays.map((o, i) => (
          <div key={i} className="absolute inset-x-[7%] text-center transition-opacity duration-300"
            style={{ top: POS[o.position], opacity: now >= o.start && now < o.end ? 1 : 0 }}>
            <OverlayText o={o} width={width} />
          </div>
        ))}
        <button onClick={() => (state === "idle" ? begin() : setState("idle"))}
          className="absolute inset-0 grid place-items-center" aria-label={state === "playing" ? "Stop preview" : "Play preview"}>
          {state !== "playing" && <span className="rounded-full bg-black/55 px-3.5 py-1.5 text-sm text-white">{state === "loading" ? "Loading…" : "▶ Preview"}</span>}
        </button>
      </div>
      <div className="mt-1.5 h-1 rounded-full bg-hover overflow-hidden"><i className="block h-full bg-olive" style={{ width: `${Math.min(100, (elapsed / Math.max(total, 0.1)) * 100)}%` }} /></div>
      <div className="note mt-1 flex justify-between"><span>{elapsed.toFixed(1)}s</span><span>{total.toFixed(1)}s</span></div>
    </div>
  );
}
