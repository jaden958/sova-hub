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
  const ids = useMemo(() => [...new Set(spec.segments.map((s) => s.asset_id))], [spec.segments]);
  const byId = useMemo(() => new Map(sources.map((s) => [s.id, s])), [sources]);
  const sign = useSigned(ids.flatMap((id) => [byId.get(id)?.storage_path, byId.get(id)?.thumb_path]));
  const refs = useRef<Record<string, HTMLVideoElement | null>>({});
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(270);
  const [playing, setPlaying] = useState(false);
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

  function start(i: number) {
    const s = spec.segments[i];
    if (!s) return;
    Object.entries(refs.current).forEach(([id, v]) => { if (v && id !== s.asset_id) v.pause(); });
    const v = refs.current[s.asset_id];
    if (!v) return;
    v.playbackRate = s.speed || 1;
    v.currentTime = s.start;
    setSeg(i);
    v.play().catch(() => setPlaying(false));
  }

  useEffect(() => {
    if (!playing) {
      Object.values(refs.current).forEach((v) => v?.pause());
      return;
    }
    start(seg);
    let raf = 0;
    const tick = () => {
      const s = spec.segments[seg];
      const v = s && refs.current[s.asset_id];
      if (s && v) {
        setElapsed(offsets[seg] + Math.max(0, v.currentTime - s.start) / (s.speed || 1));
        if (v.currentTime >= s.end - 0.03 || v.ended) {
          const next = seg + 1 < spec.segments.length ? seg + 1 : 0;
          if (next === seg) start(seg); else setSeg(next);
          return;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, seg, spec]);

  const active = spec.segments[seg]?.asset_id;
  const grade = GRADES.find((g) => g.id === spec.grade)?.css || "none";
  const { zoom = 1, x = 0.5, y = 0.5 } = spec.crop || {};
  const shown = spec.overlays.filter((o) => elapsed >= o.start && elapsed < o.end);
  const firstThumb = sign(byId.get(spec.segments[0]?.asset_id)?.thumb_path);

  return (
    <div className="relative">
      <div ref={box} className="relative overflow-hidden rounded-lg bg-black" style={{ aspectRatio: "9/16" }}>
        {ids.map((id) => (
          <video key={id} ref={(el) => { refs.current[id] = el; }} src={sign(byId.get(id)?.storage_path)} poster={id === spec.segments[0]?.asset_id ? firstThumb : undefined}
            muted playsInline preload="auto" className="absolute inset-0 size-full object-cover"
            style={{ opacity: id === active ? 1 : 0, transform: `scale(${zoom})`, transformOrigin: `${x * 100}% ${y * 100}%`, filter: grade }} />
        ))}
        {(playing ? shown : spec.overlays.filter((o) => o.start < 0.5)).map((o, i) => (
          <div key={i} className="absolute inset-x-[7%] text-center" style={{ top: POS[o.position] }}>
            <OverlayText o={o} width={width} />
          </div>
        ))}
        <button onClick={() => { if (!playing) { setSeg(0); setElapsed(0); } setPlaying(!playing); }}
          className="absolute inset-0 grid place-items-center" aria-label={playing ? "Pause preview" : "Play preview"}>
          {!playing && <span className="rounded-full bg-black/55 px-3.5 py-1.5 text-sm text-white">▶ Preview</span>}
        </button>
      </div>
      <div className="mt-1.5 h-1 rounded-full bg-hover overflow-hidden"><i className="block h-full bg-olive" style={{ width: `${Math.min(100, (elapsed / Math.max(total, 0.1)) * 100)}%` }} /></div>
      <div className="note mt-1 flex justify-between"><span>{elapsed.toFixed(1)}s</span><span>{total.toFixed(1)}s</span></div>
    </div>
  );
}
