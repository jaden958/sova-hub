"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Empty, Field, Modal, PageHead, Seg } from "@/components/ui";
import { Media } from "@/components/Media";
import { MODES, type Asset, type PerfWindow, type Performance } from "@/lib/types";

const METRICS: [keyof Performance, string][] = [["views", "Views"], ["reach", "Reach"], ["avg_watch_s", "Avg watch (s)"], ["likes", "Likes"], ["comments", "Comments"], ["shares", "Shares"], ["saves", "Saves"], ["follows", "Followers"]];
type Row = { id: string; hook: string; post_type: string; instagram_url: string; assets: Asset | null; concepts: { title: string; pillar: string; mode: string; model_id: string | null } | null; performance: Performance[] };
type By = "origin" | "pillar" | "mode" | "model" | "hook";
type Reco = { summary: string; recommendations: { title: string; why: string; try_next: string }[]; caveats?: string };

export default function PerformancePage() {
  const db = supabaseBrowser();
  const [rows, setRows] = useState<Row[]>([]);
  const [period, setPeriod] = useState<PerfWindow>("72h");
  const [by, setBy] = useState<By>("origin");
  const [metric, setMetric] = useState<"views" | "saves" | "follows">("views");
  const [models, setModels] = useState<Record<string, string>>({});
  const [addOpen, setAddOpen] = useState(false);
  const [reco, setReco] = useState<Reco | null>(null);
  const [recoBusy, setRecoBusy] = useState(false);
  const [recoErr, setRecoErr] = useState("");

  const load = useCallback(async () => {
    const { data } = await db.from("reels").select("id, hook, post_type, instagram_url, assets(*), concepts(title, pillar, mode, model_id), performance(*)").eq("publish_status", "published").order("publish_date", { ascending: false, nullsFirst: false });
    setRows((data as unknown as Row[]) || []);
  }, [db]);
  useEffect(() => { load(); db.from("gen_models").select("id, name").then(({ data }) => setModels(Object.fromEntries((data || []).map((m) => [m.id, m.name])))); }, [load, db]);

  const val = (r: Row, k: keyof Performance) => r.performance.find((p) => p.period === period)?.[k] as number | null | undefined;
  async function save(r: Row, k: keyof Performance, raw: string) {
    const v = raw === "" ? null : Number(raw);
    const existing = r.performance.find((p) => p.period === period);
    if ((existing?.[k] ?? null) === v) return;
    const { data } = await db.from("performance").upsert({ reel_id: r.id, period, [k]: v, recorded_at: new Date().toISOString() }, { onConflict: "reel_id,period" }).select("*").single();
    if (data) setRows((rs) => rs.map((x) => (x.id === r.id ? { ...x, performance: [...x.performance.filter((p) => p.period !== period), data as Performance] } : x)));
  }

  const groups = useMemo(() => {
    const g: Record<string, number[]> = {};
    rows.forEach((r) => {
      const v = val(r, metric);
      if (v == null) return;
      const key = by === "origin" ? (r.assets?.origin === "ai" ? "AI-generated" : "Original")
        : by === "pillar" ? r.concepts?.pillar || "No pillar"
        : by === "mode" ? MODES.find((m) => m.id === r.concepts?.mode)?.label || "Original content"
        : by === "model" ? (r.concepts?.model_id ? models[r.concepts.model_id] : "Original content")
        : r.hook || "No hook";
      (g[key] ||= []).push(v);
    });
    return Object.entries(g).map(([k, v]) => [k, v.reduce((s, x) => s + x, 0) / v.length, v.length] as const).sort((a, b) => b[1] - a[1]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, period, by, metric, models]);
  const max = Math.max(1, ...groups.map((g) => g[1]));

  async function ask() {
    setRecoBusy(true); setRecoErr("");
    const r = await fetch("/api/performance/recommend", { method: "POST" });
    const j = await r.json(); setRecoBusy(false);
    if (!r.ok) return setRecoErr(j.error || "Could not get recommendations.");
    setReco(j);
  }

  return (
    <div>
      <PageHead title="Performance" lede="Enter Instagram numbers by hand at 24 hours, 72 hours and seven days. Comparisons stay simple on purpose.">
        <Seg options={[["24h", "24 hours"], ["72h", "72 hours"], ["7d", "7 days"]]} value={period} onChange={setPeriod} />
        <button className="btn" onClick={() => setAddOpen(true)}>Track an original reel</button>
      </PageHead>

      <div className="card !p-0 overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-[13px] text-mute"><th className="p-3 font-normal">Reel</th>{METRICS.map(([k, l]) => <th key={k} className="p-3 font-normal whitespace-nowrap">{l}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.id}-${period}`} className="border-t border-line">
                <td className="p-3 min-w-56">
                  <div className="flex items-center gap-2.5"><div className="w-10 shrink-0"><Media asset={r.assets} ratio="9/16" /></div>
                    <div><b className="font-medium">{r.concepts?.title || r.assets?.title}</b><div className="note">{r.post_type === "trial" ? "Trial Reel" : "Regular post"} · {r.assets?.origin === "ai" ? "AI" : "Original"}{r.instagram_url?.startsWith("https://") && <> · <a className="btn-link" href={r.instagram_url} target="_blank" rel="noopener">Open</a></>}</div></div></div>
                </td>
                {METRICS.map(([k]) => (
                  <td key={k} className="p-2"><input className="input !min-w-20 text-right tabular-nums" type="number" min="0" step="any" defaultValue={val(r, k) ?? ""} aria-label={`${k} ${period}`} onBlur={(e) => save(r, k, e.target.value)} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <div className="p-4"><Empty>Mark approved reels as Published in the review queue, or track an original reel, to record results here.</Empty></div>}
      </div>

      <div className="grid gap-5 mt-6 lg:grid-cols-[2fr_1fr]">
        <section className="card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="h2">Average {metric} by</h2>
            <div className="flex gap-2">
              <select className="select !w-auto" value={metric} onChange={(e) => setMetric(e.target.value as typeof metric)} aria-label="Metric"><option value="views">Views</option><option value="saves">Saves</option><option value="follows">Followers gained</option></select>
              <select className="select !w-auto" value={by} onChange={(e) => setBy(e.target.value as By)} aria-label="Group by"><option value="origin">Original vs AI</option><option value="pillar">Content pillar</option><option value="mode">Generation mode</option><option value="model">Model</option><option value="hook">Opening hook</option></select>
            </div>
          </div>
          {groups.length ? groups.map(([k, v, n]) => (
            <div key={k} className="grid grid-cols-[minmax(0,12em)_minmax(0,1fr)_auto] items-center gap-3 py-1.5 text-sm">
              <span className="truncate" title={k}>{k}</span>
              <span className="h-2 rounded-full bg-hover overflow-hidden"><i className="block h-full bg-olive" style={{ width: `${(v / max) * 100}%` }} /></span>
              <span className="tabular-nums whitespace-nowrap">{Math.round(v).toLocaleString()} · {n} reel{n === 1 ? "" : "s"}</span>
            </div>
          )) : <Empty>No {metric} entered for the {period} window yet.</Empty>}
          {groups.some((g) => g[2] < 3) && <p className="note mt-2">Groups with fewer than three reels are too small to draw conclusions from.</p>}
        </section>
        <section className="card">
          <h2 className="h2 mb-1">Claude's recommendations</h2>
          <p className="note mb-3">Claude reviews all published results and suggests where to take the next batches.</p>
          <button className="btn btn-pri" disabled={recoBusy} onClick={ask}>{recoBusy ? "Reviewing results…" : "Ask Claude"}</button>
          {recoErr && <p className="text-sm text-warn mt-2">{recoErr}</p>}
          {reco && (
            <div className="mt-4 space-y-3 text-sm">
              <p>{reco.summary}</p>
              {reco.recommendations.map((x) => <div key={x.title} className="border-t border-line pt-2"><b className="font-medium">{x.title}</b><p className="text-mute">{x.why}</p><p><span className="note">Try next: </span>{x.try_next}</p></div>)}
              {reco.caveats && <p className="note">{reco.caveats}</p>}
            </div>
          )}
        </section>
      </div>
      {addOpen && <AddOriginal onClose={() => setAddOpen(false)} onAdded={() => { setAddOpen(false); load(); }} />}
    </div>
  );
}

function AddOriginal({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const db = supabaseBrowser();
  const [assets, setAssets] = useState<Asset[]>([]);
  const [pick, setPick] = useState("");
  const [url, setUrl] = useState("");
  const [type, setType] = useState<"trial" | "regular">("regular");
  const [err, setErr] = useState("");
  useEffect(() => {
    (async () => {
      const { data } = await db.from("assets").select("*").eq("origin", "original").eq("kind", "video").order("created_at", { ascending: false });
      const { data: tracked } = await db.from("reels").select("asset_id");
      const t = new Set((tracked || []).map((x) => x.asset_id));
      setAssets(((data as Asset[]) || []).filter((a) => !t.has(a.id)));
    })();
  }, [db]);
  async function add() {
    const { error } = await db.from("reels").insert({ asset_id: pick, status: "approved", publish_status: "published", post_type: type, instagram_url: url, caption: "", hook: "" });
    if (error) return setErr(error.message);
    onAdded();
  }
  return (
    <Modal title="Track an original reel" onClose={onClose}>
      <p className="note mb-3">Add your creator's published reels so they can be compared with AI-generated ones.</p>
      <div className="grid gap-3">
        <Field label="Video"><select className="select" value={pick} onChange={(e) => setPick(e.target.value)}><option value="">Choose…</option>{assets.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}</select></Field>
        <Field label="Post type"><select className="select" value={type} onChange={(e) => setType(e.target.value as typeof type)}><option value="regular">Regular post</option><option value="trial">Trial Reel</option></select></Field>
        <Field label="Instagram post URL"><input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.instagram.com/reel/…" /></Field>
        {err && <p className="text-sm text-warn">{err}</p>}
      </div>
      <div className="mt-4 flex gap-2"><button className="btn btn-pri" disabled={!pick} onClick={add}>Add</button><button className="btn" onClick={onClose}>Cancel</button></div>
    </Modal>
  );
}
