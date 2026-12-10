"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Media, signedUrl } from "@/components/Media";
import EditPreview from "@/components/EditPreview";
import { Banner, Empty, Field, PageHead, Seg } from "@/components/ui";
import { timelineFrames } from "@/lib/frames";
import { GRADES, VARIABLES, specDuration, type Asset, type EditSpec, type Overlay, type Variation } from "@/lib/types";

type Batch = { id: string; goal: string; summary: string; created_at: string };

export default function VariationsPage() {
  const db = supabaseBrowser();
  const [videos, setVideos] = useState<Asset[]>([]);
  const [items, setItems] = useState<Variation[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [goal, setGoal] = useState("");
  const [count, setCount] = useState<3 | 5 | 8 | 10>(5);
  const [vars, setVars] = useState<string[]>(VARIABLES.map((v) => v.id));
  const [length, setLength] = useState(8);
  const [approach, setApproach] = useState<"explore" | "controlled">("explore");
  const [instructions, setInstructions] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const [v, it, b] = await Promise.all([
      db.from("assets").select("*").eq("kind", "video").neq("origin", "ai").order("created_at", { ascending: false }),
      db.from("variations").select("*").neq("status", "rejected").order("created_at", { ascending: false }).limit(80),
      db.from("variation_batches").select("id, goal, summary, created_at").order("created_at", { ascending: false }).limit(10),
    ]);
    setVideos((v.data as Asset[]) || []);
    setItems((it.data as Variation[]) || []);
    setBatches((b.data as Batch[]) || []);
  }, [db]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const src = new URLSearchParams(window.location.search).get("src");
    if (src) setPicked(src.split(",").filter(Boolean).slice(0, 6));
  }, []);

  const byId = useMemo(() => new Map(videos.map((v) => [v.id, v])), [videos]);

  /** Makes sure each chosen video has a per-second timeline of frames stored, so Claude can cut against real moments. */
  async function prepareTimelines(ids: string[]) {
    for (const id of ids) {
      const a = byId.get(id);
      if (!a || (Array.isArray(a.timeline) && a.timeline.length)) continue;
      setBusy(`Reading the timeline of “${a.title}”…`);
      const url = await signedUrl(a.storage_path);
      if (!url) throw new Error(`Could not open “${a.title}”.`);
      const { frames, duration } = await timelineFrames(url, 1, 16);
      const timeline: { t: number; path: string }[] = [];
      for (const [i, f] of frames.entries()) {
        const path = `timeline/${a.id}/t-${String(i).padStart(3, "0")}.jpg`;
        const { error } = await db.storage.from("media").upload(path, f.blob, { contentType: "image/jpeg", upsert: true });
        if (error) throw error;
        timeline.push({ t: f.t, path });
      }
      await db.from("assets").update({ timeline, duration_s: a.duration_s || duration }).eq("id", a.id);
    }
  }

  async function generate() {
    setError("");
    try {
      await prepareTimelines(picked);
      setBusy("Claude is studying the footage and writing edit plans… usually under a minute.");
      const res = await fetch("/api/variations/generate", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceIds: picked, goal, count, variables: vars, targetLength: length, approach, instructions }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not draft edit plans.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy("");
    }
  }

  async function save(id: string, values: Partial<Variation>) {
    setItems((list) => list.map((v) => (v.id === id ? { ...v, ...values } : v)));
    await db.from("variations").update({ ...values, updated_at: new Date().toISOString() }).eq("id", id);
  }

  function exportPlan() {
    const approved = items.filter((v) => v.status === "approved");
    const groups = [...new Set(approved.map((v) => v.test_group || "—"))].sort();
    const lines: string[] = [`SOVA Trial Reel test plan — ${new Date().toLocaleDateString()}`, ""];
    for (const g of groups) {
      lines.push(`TEST GROUP ${g}`, "Post these as separate Trial Reels at about the same time and compare after 72 hours.", "");
      approved.filter((v) => (v.test_group || "—") === g).forEach((v, i) => {
        lines.push(`${g}${i + 1}. ${v.title}  (tests: ${v.variable})`, `Why: ${v.hypothesis}`, `Hook: ${v.hook || "—"}`, `Length: ${specDuration(v.spec).toFixed(1)}s · Colour: ${v.spec.grade}`, "Cuts:");
        v.spec.segments.forEach((s) => lines.push(`  - ${byId.get(s.asset_id)?.title || s.asset_id}: ${s.start.toFixed(1)}s to ${s.end.toFixed(1)}s${s.speed !== 1 ? ` at ${s.speed}x` : ""}`));
        if (v.spec.overlays.length) { lines.push("Text:"); v.spec.overlays.forEach((o) => lines.push(`  - "${o.text}" ${o.start.toFixed(1)}–${o.end.toFixed(1)}s, ${o.position}`)); }
        lines.push(`Audio: ${v.audio_note || "pick a trending sound in Instagram"}`, "Caption:", v.caption, "");
      });
    }
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/plain" }));
    const a = document.createElement("a"); a.href = url; a.download = `sova-test-plan-${new Date().toISOString().slice(0, 10)}.txt`; a.click();
    URL.revokeObjectURL(url);
  }

  const latest = batches[0];
  const visible = items.filter((v) => v.status !== "rejected");
  const groups = [...new Set(visible.map((v) => v.test_group || "—"))].sort();

  return (
    <div>
      <PageHead title="Variations" lede="Turn your real footage into Trial Reel tests: new hooks, cuts, lengths, crops and colour. No AI video, no AI label, and only cents of Claude per batch.">
        {items.some((v) => v.status === "approved") && <button className="btn" onClick={exportPlan}>Export test plan</button>}
      </PageHead>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] items-start">
        <section className="card space-y-4">
          <div>
            <h2 className="h2 mb-1">1. Choose footage</h2>
            <p className="note mb-2.5">Pick 1–6 videos. Choose several to let Claude combine shots.</p>
            {videos.length ? (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2 max-h-80 overflow-y-auto">
                {videos.map((v) => (
                  <button key={v.id} title={v.title} aria-pressed={picked.includes(v.id)}
                    onClick={() => setPicked(picked.includes(v.id) ? picked.filter((x) => x !== v.id) : [...picked, v.id].slice(0, 6))}
                    className={`text-left rounded-md ${picked.includes(v.id) ? "outline-[3px] outline outline-olive" : "opacity-85"}`}>
                    <Media asset={v} ratio="9/16" />
                    <span className="block truncate text-[11.5px] mt-1 text-mute">{v.title}</span>
                  </button>
                ))}
              </div>
            ) : <Empty>Upload videos in the Content library first.</Empty>}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="What are you trying to learn?" full>
              <input className="input" value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="e.g. Which hook makes people stop on Mahogany Teakwood" />
            </Field>
            <Field label="Approach" full>
              <Seg<"explore" | "controlled"> options={[["explore", "Explore: every version different"], ["controlled", "A/B test: change one thing"]]} value={approach} onChange={setApproach} />
            </Field>
            <Field label="Number of versions"><Seg<3 | 5 | 8 | 10> options={[[3, "3"], [5, "5"], [8, "8"], [10, "10"]]} value={count} onChange={setCount} /></Field>
            <Field label="Target length">
              <select className="select" value={length} onChange={(e) => setLength(Number(e.target.value))}>
                {[6, 8, 10, 12, 15, 20].map((n) => <option key={n} value={n}>{n} seconds</option>)}
              </select>
            </Field>
            <div className="sm:col-span-2">
              <span className="text-[13px] text-mute">Test these</span>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {VARIABLES.map((v) => (
                  <button key={v.id} title={v.help} onClick={() => setVars(vars.includes(v.id) ? vars.filter((x) => x !== v.id) : [...vars, v.id])}
                    className={`min-h-9 rounded-full border px-3 text-[13.5px] ${vars.includes(v.id) ? "bg-olive border-olive text-white" : "border-line bg-panel"}`}>{v.label}</button>
                ))}
              </div>
            </div>
            <Field label="Creative instructions (optional)" full>
              <textarea className="textarea" value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="e.g. Lean into the hotel feeling; one version should open on the match strike" />
            </Field>
          </div>
          {error && <p className="text-sm text-warn">{error}</p>}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="note">{busy || "The first run on a video reads its timeline once (a few seconds), then it's saved."}</span>
            <button className="btn btn-pri" disabled={!!busy || !picked.length} onClick={generate}>{busy ? "Working…" : `Plan ${count} versions`}</button>
          </div>
        </section>

        <section>
          {latest?.summary && <div className="mb-4"><Banner>{latest.summary}</Banner></div>}
          {visible.length ? groups.map((g) => (
            <div key={g} className="mb-6">
              <h2 className="h2 mb-2">Test group {g}</h2>
              <div className="grid gap-4">
                {visible.filter((v) => (v.test_group || "—") === g).map((v) => (
                  <VariationCard key={`${v.id}-${v.version}`} v={v} videos={videos} onSave={(values) => save(v.id, values)} />
                ))}
              </div>
            </div>
          )) : <div className="card"><Empty>Edit plans appear here. Each one is a version to post as its own Trial Reel.</Empty></div>}
        </section>
      </div>
    </div>
  );
}

function VariationCard({ v, videos, onSave }: { v: Variation; videos: Asset[]; onSave: (values: Partial<Variation>) => void }) {
  const [spec, setSpec] = useState<EditSpec>(v.spec);
  const [edit, setEdit] = useState(false);
  const [copied, setCopied] = useState(false);
  const titleOf = (id: string) => videos.find((x) => x.id === id)?.title || "Missing video";
  const sources = videos.filter((x) => spec.segments.some((s) => s.asset_id === x.id));

  function update(next: EditSpec) {
    setSpec(next);
    onSave({ spec: next, hook: next.overlays[0]?.text ?? v.hook });
  }
  const setOverlay = (i: number, o: Partial<Overlay>) => update({ ...spec, overlays: spec.overlays.map((x, j) => (j === i ? { ...x, ...o } : x)) });
  const setSegment = (i: number, s: Partial<EditSpec["segments"][number]>) => update({ ...spec, segments: spec.segments.map((x, j) => (j === i ? { ...x, ...s } : x)) });

  async function copyPlan() {
    const text = [
      `${v.title} (tests: ${v.variable})`, v.hypothesis, "",
      "Cuts:", ...spec.segments.map((s) => `- ${titleOf(s.asset_id)}: ${s.start.toFixed(1)}s to ${s.end.toFixed(1)}s${s.speed !== 1 ? ` at ${s.speed}x` : ""}`),
      `Crop: ${spec.crop.zoom.toFixed(2)}x · Colour: ${spec.grade}`,
      "Text:", ...spec.overlays.map((o) => `- "${o.text}" ${o.start.toFixed(1)}–${o.end.toFixed(1)}s, ${o.position}`),
      "", `Audio: ${v.audio_note}`, "", "Caption:", v.caption,
    ].join("\n");
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* blocked */ }
  }

  return (
    <article className="card grid gap-4 sm:grid-cols-[200px_minmax(0,1fr)]">
      <div className="max-w-[220px]"><EditPreview spec={spec} sources={sources} /></div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div><b className="font-medium">{v.title}</b><div className="note">{specDuration(spec).toFixed(1)}s · {spec.segments.length} cut{spec.segments.length === 1 ? "" : "s"}</div></div>
          <div className="flex gap-1.5">
            <span className="tag tag-soft">Tests: {VARIABLES.find((x) => x.id === v.variable)?.label || v.variable}</span>
            {v.status === "approved" && <span className="tag tag-ok">Approved</span>}
          </div>
        </div>
        <p className="text-sm text-mute mt-1.5">{v.hypothesis}</p>

        <div className="mt-3 grid gap-2">
          {spec.overlays.map((o, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 items-center">
              <input className="input" value={o.text} aria-label={`Text ${i + 1}`} onChange={(e) => setSpec({ ...spec, overlays: spec.overlays.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} onBlur={(e) => setOverlay(i, { text: e.target.value })} />
              <span className="note whitespace-nowrap">{o.start.toFixed(1)}–{o.end.toFixed(1)}s · {o.position}</span>
            </div>
          ))}
        </div>

        {edit && (
          <div className="mt-3 grid gap-3 rounded-lg bg-bg p-3">
            <div className="text-[13px] text-mute">Cuts</div>
            {spec.segments.map((s, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,1fr)_repeat(3,72px)_auto] gap-2 items-center text-sm">
                <span className="truncate" title={titleOf(s.asset_id)}>{titleOf(s.asset_id)}</span>
                <input className="input !min-h-8" type="number" step="0.1" min="0" aria-label="Start (s)" value={s.start} onChange={(e) => setSegment(i, { start: Number(e.target.value) })} />
                <input className="input !min-h-8" type="number" step="0.1" min="0" aria-label="End (s)" value={s.end} onChange={(e) => setSegment(i, { end: Number(e.target.value) })} />
                <select className="select !min-h-8" aria-label="Speed" value={s.speed} onChange={(e) => setSegment(i, { speed: Number(e.target.value) })}>
                  {[0.5, 0.75, 1, 1.25, 1.5].map((n) => <option key={n} value={n}>{n}x</option>)}
                </select>
                <button className="btn btn-sm" aria-label="Remove cut" disabled={spec.segments.length < 2} onClick={() => update({ ...spec, segments: spec.segments.filter((_, j) => j !== i) })}>×</button>
              </div>
            ))}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={`Crop zoom (${spec.crop.zoom.toFixed(2)}x)`}>
                <input type="range" min="1" max="1.6" step="0.05" value={spec.crop.zoom} onChange={(e) => update({ ...spec, crop: { ...spec.crop, zoom: Number(e.target.value) } })} />
              </Field>
              <Field label="Colour">
                <select className="select" value={spec.grade} onChange={(e) => update({ ...spec, grade: e.target.value as EditSpec["grade"] })}>
                  {GRADES.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
                </select>
              </Field>
            </div>
            {spec.overlays.map((o, i) => (
              <div key={i} className="grid grid-cols-[repeat(2,72px)_minmax(0,1fr)_minmax(0,1fr)_auto] gap-2 items-center text-sm">
                <input className="input !min-h-8" type="number" step="0.1" min="0" aria-label="Text start (s)" value={o.start} onChange={(e) => setOverlay(i, { start: Number(e.target.value) })} />
                <input className="input !min-h-8" type="number" step="0.1" min="0" aria-label="Text end (s)" value={o.end} onChange={(e) => setOverlay(i, { end: Number(e.target.value) })} />
                <select className="select !min-h-8" aria-label="Position" value={o.position} onChange={(e) => setOverlay(i, { position: e.target.value as Overlay["position"] })}>
                  <option value="top">Top</option><option value="center">Centre</option><option value="lower">Lower</option>
                </select>
                <select className="select !min-h-8" aria-label="Style" value={o.style} onChange={(e) => setOverlay(i, { style: e.target.value as Overlay["style"] })}>
                  <option value="hook">Hook</option><option value="label">Label</option><option value="cta">Button</option>
                </select>
                <button className="btn btn-sm" aria-label="Remove text" onClick={() => update({ ...spec, overlays: spec.overlays.filter((_, j) => j !== i) })}>×</button>
              </div>
            ))}
            <button className="btn btn-sm justify-self-start" onClick={() => update({ ...spec, overlays: [...spec.overlays, { text: "New text", start: 0, end: Math.min(3, specDuration(spec)), position: "top", style: "hook" }] })}>Add text</button>
          </div>
        )}

        <div className="mt-3 grid gap-3">
          <Field label="Caption"><textarea className="textarea" defaultValue={v.caption} onBlur={(e) => onSave({ caption: e.target.value })} /></Field>
          <Field label="Audio to pick in Instagram"><input className="input" defaultValue={v.audio_note} onBlur={(e) => onSave({ audio_note: e.target.value })} /></Field>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <button className={`btn btn-sm ${v.status === "approved" ? "" : "btn-pri"}`} onClick={() => onSave({ status: v.status === "approved" ? "draft" : "approved" })}>{v.status === "approved" ? "Unapprove" : "Approve"}</button>
          <button className="btn btn-sm" onClick={() => setEdit(!edit)}>{edit ? "Done editing" : "Edit cuts & text"}</button>
          <button className="btn btn-sm" onClick={copyPlan}>{copied ? "Copied" : "Copy edit plan"}</button>
          <button className="btn btn-sm" disabled title="Rendering finished MP4s is the next phase">Render MP4 (soon)</button>
          <button className="btn btn-sm" onClick={() => onSave({ status: "rejected" })}>Discard</button>
        </div>
      </div>
    </article>
  );
}
