"use client";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Media } from "@/components/Media";
import { useRole } from "@/components/Shell";
import { Banner, Empty, Field, Modal, PageHead, Seg, fmtDate } from "@/components/ui";
import { estimateCost, money } from "@/lib/cost";
import { MODES, type Asset, type Concept, type GenModel, type Job, type ModeId } from "@/lib/types";

const JOB_LABEL: Record<string, string> = { queued: "Queued", processing: "Processing", completed: "Completed", failed: "Failed", cancelled: "Cancelled", nsfw: "Failed (moderation)" };

export default function Page() {
  return <Suspense fallback={<p className="note">Loading…</p>}><Studio /></Suspense>;
}

function Studio() {
  const db = supabaseBrowser();
  const role = useRole();
  const params = useSearchParams();
  const [assets, setAssets] = useState<Asset[]>([]);
  const [models, setModels] = useState<GenModel[]>([]);
  const [brand, setBrand] = useState<{ pillars: string[]; currency: string; batch_limit: number | null } | null>(null);
  const [concepts, setConcepts] = useState<Concept[]>([]);
  const [jobs, setJobs] = useState<(Job & { concepts: { title: string } | null })[]>([]);

  const [refs, setRefs] = useState<string[]>(() => (params.get("refs") || "").split(",").filter(Boolean));
  const [pick, setPick] = useState(false);
  const [mode, setMode] = useState<ModeId>("similar");
  const [count, setCount] = useState<3 | 5 | 10 | 20>(5);
  const [aspect, setAspect] = useState("9:16");
  const [duration, setDuration] = useState(8);
  const [pillar, setPillar] = useState("");
  const [visibility, setVisibility] = useState<"Hidden" | "Subtle" | "Featured">("Featured");
  const [modelId, setModelId] = useState<string>("");
  const [instructions, setInstructions] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const [a, m, b, c, j] = await Promise.all([
      db.from("assets").select("*").order("created_at", { ascending: false }).limit(500),
      db.from("gen_models").select("*").eq("active", true).order("sort"),
      db.from("brand_profile").select("pillars, currency, batch_limit").eq("id", 1).single(),
      db.from("concepts").select("*").neq("status", "rejected").order("created_at", { ascending: false }).limit(80),
      db.from("jobs").select("*, concepts(title)").order("submitted_at", { ascending: false }).limit(40),
    ]);
    setAssets((a.data as Asset[]) || []);
    setModels((m.data as GenModel[]) || []);
    setBrand(b.data);
    setConcepts((c.data as Concept[]) || []);
    setJobs((j.data as typeof jobs) || []);
  }, [db]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!modelId && models.length) setModelId(models[0].id); }, [models, modelId]);

  const model = models.find((m) => m.id === modelId) || null;
  const durations = model?.durations.length ? model.durations : [5, 8, 10, 15];
  useEffect(() => { if (model?.durations.length && !model.durations.includes(duration)) setDuration(model.durations[0]); }, [model, duration]);

  const liveConcepts = useMemo(() => new Set(jobs.filter((j) => ["queued", "processing", "completed"].includes(j.status)).map((j) => j.concept_id)), [jobs]);
  const open = concepts.filter((c) => !liveConcepts.has(c.id));
  const approved = open.filter((c) => c.status === "approved");
  const refAssets = refs.map((id) => assets.find((a) => a.id === id)).filter(Boolean) as Asset[];
  const needsRefs = mode !== "original" && mode !== "experimental";

  async function generate() {
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/concepts/generate", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ referenceIds: refs, mode, count, durationS: duration, aspectRatio: aspect, pillar, productVisibility: visibility, instructions, modelId: modelId || null }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Generation failed.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Generation failed.");
    } finally { setBusy(false); }
  }

  async function updateConcept(id: string, values: Partial<Concept>) {
    setConcepts((cs) => cs.map((c) => (c.id === id ? { ...c, ...values } : c)));
    await db.from("concepts").update({ ...values, updated_at: new Date().toISOString() }).eq("id", id);
  }

  async function refresh() {
    setRefreshing(true);
    await fetch("/api/jobs/refresh", { method: "POST" });
    await load(); setRefreshing(false);
  }

  function exportPrompts() {
    const text = approved.map((c, i) => `# ${i + 1}. ${c.title}\nModel: ${models.find((m) => m.id === c.model_id)?.name || "—"} · ${c.duration_s}s · ${c.aspect_ratio}\n\nPROMPT\n${c.prompt}\n\nNEGATIVE\n${c.negative_prompt || "—"}\n\nCAPTION\n${c.caption}\n`).join("\n---\n\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = document.createElement("a"); a.href = url; a.download = `sova-prompts-${new Date().toISOString().slice(0, 10)}.txt`; a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div>
      <PageHead title="Generate (AI)" lede="New scenes made with Higgsfield, around your real candle. Choose reference content and a mode. Claude, as your Executive Creative Director, drafts briefs from the brand profile, the AI usage rules and past results. Nothing paid happens until you approve and confirm." />
      <div className="grid gap-5 lg:grid-cols-2 items-start">
        <div className="space-y-5">
          <section className="card">
            <div className="flex items-center justify-between"><h2 className="h2">1. Reference content</h2><button className="btn btn-sm" onClick={() => setPick(!pick)}>{pick ? "Done" : "Choose from library"}</button></div>
            {refAssets.length ? (
              <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(76px,1fr))] gap-2">
                {refAssets.map((a) => (
                  <div key={a.id} className="relative"><Media asset={a} ratio="1/1" />
                    <button aria-label={`Remove ${a.title}`} onClick={() => setRefs(refs.filter((x) => x !== a.id))} className="absolute right-1 top-1 size-6 rounded-full bg-black/60 text-white leading-none">×</button>
                  </div>
                ))}
              </div>
            ) : <p className="note mt-2">{needsRefs ? "Select one or more pieces to work from." : "Optional for this mode."}</p>}
            {pick && (
              <div className="mt-3 max-h-72 overflow-y-auto border-t border-line pt-3 grid grid-cols-[repeat(auto-fill,minmax(76px,1fr))] gap-2">
                {assets.map((a) => (
                  <button key={a.id} aria-label={a.title} aria-pressed={refs.includes(a.id)} onClick={() => setRefs(refs.includes(a.id) ? refs.filter((x) => x !== a.id) : [...refs, a.id].slice(0, 12))}
                    className={refs.includes(a.id) ? "outline-[3px] outline outline-olive rounded-md" : "opacity-80"}><Media asset={a} ratio="1/1" /></button>
                ))}
              </div>
            )}
          </section>

          <section className="card">
            <h2 className="h2 mb-2.5">2. Generation mode</h2>
            <div className="grid gap-2">
              {MODES.map((m) => (
                <button key={m.id} onClick={() => setMode(m.id)} className={`text-left rounded-[10px] border px-3 py-2.5 ${mode === m.id ? "border-olive bg-soft" : "border-line bg-panel"}`}>
                  <b className="block font-medium">{m.label}</b><span className="text-[13px] text-mute">{m.help}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="card">
            <h2 className="h2 mb-2.5">3. Settings</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Number of concepts"><Seg<3 | 5 | 10 | 20> options={[[3, "3"], [5, "5"], [10, "10"], [20, "20"]]} value={count} onChange={setCount} /></Field>
              <Field label="Preferred generation model">
                <select className="select" value={modelId} onChange={(e) => setModelId(e.target.value)}>{models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
              </Field>
              <Field label="Aspect ratio">
                <select className="select" value={aspect} onChange={(e) => setAspect(e.target.value)}>
                  {(model?.aspect_ratios.length ? model.aspect_ratios : ["9:16"]).map((r) => <option key={r}>{r}</option>)}
                </select>
              </Field>
              <Field label="Video duration (seconds)">
                <select className="select" value={duration} onChange={(e) => setDuration(Number(e.target.value))}>{durations.map((d) => <option key={d} value={d}>{d}</option>)}</select>
              </Field>
              <Field label="Content pillar">
                <select className="select" value={pillar} onChange={(e) => setPillar(e.target.value)}><option value="">Any</option>{brand?.pillars.map((p) => <option key={p}>{p}</option>)}</select>
              </Field>
              <Field label="Product visibility">
                <select className="select" value={visibility} onChange={(e) => setVisibility(e.target.value as typeof visibility)}><option value="Featured">Featured (hero)</option><option value="Subtle">Subtle (in the scene)</option></select>
              </Field>
              <Field label="Creative instructions" full><textarea className="textarea" placeholder="e.g. more architectural, avoid bathrooms this week" value={instructions} onChange={(e) => setInstructions(e.target.value)} /></Field>
            </div>
            {model && <p className="note mt-2">{model.notes}{model.price_per_second == null && model.price_per_generation == null ? " · No price set, so costs can't be estimated." : ""}</p>}
            {error && <p className="mt-3 text-sm text-warn">{error}</p>}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <span className="note">{busy ? "Claude is studying the references and drafting… usually 30–90 seconds." : "Briefs are free to draft; only video generation costs money."}</span>
              <button className="btn btn-pri" disabled={busy || (needsRefs && !refs.length)} onClick={generate}>{busy ? "Drafting briefs…" : `Generate ${count} concepts`}</button>
            </div>
          </section>
        </div>

        <div className="space-y-5">
          <section className="card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="h2">Concepts</h2>
              <div className="flex gap-2">
                {open.some((c) => c.status === "draft") && <button className="btn btn-sm" onClick={() => open.filter((c) => c.status === "draft").forEach((c) => updateConcept(c.id, { status: "approved" }))}>Approve all</button>}
                {approved.length > 0 && <button className="btn btn-sm" onClick={exportPrompts}>Export prompts</button>}
              </div>
            </div>
            {open.length ? open.map((c) => (
              <ConceptCard key={`${c.id}-${c.version}`} c={c} models={models} assets={assets} onChange={(v) => updateConcept(c.id, v)}
                onRegenerated={(n) => setConcepts((cs) => cs.map((x) => (x.id === n.id ? n : x)))} />
            )) : <Empty>Drafted briefs appear here for approval before any video is generated.</Empty>}
            {approved.length > 0 && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[10px] bg-soft p-3">
                <div><b>{approved.length} ready for generation</b><div className="note">Review the estimate on the next step.</div></div>
                <button className="btn btn-pri" onClick={() => setSending(true)}>Send to Higgsfield</button>
              </div>
            )}
          </section>

          <section className="card">
            <div className="flex items-center justify-between gap-2"><h2 className="h2">Generation jobs</h2><button className="btn btn-sm" disabled={refreshing} onClick={refresh}>{refreshing ? "Checking…" : "Refresh status"}</button></div>
            <p className="note">Jobs keep running after you close this page. Finished videos land in the review queue.</p>
            {msg && <p className="note mt-1">{msg}</p>}
            {jobs.length ? (
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-[13px] text-mute"><th className="py-2 pr-2 font-normal">Concept</th><th className="py-2 pr-2 font-normal">Status</th><th className="py-2 pr-2 font-normal text-right">Cost</th><th /></tr></thead>
                  <tbody>{jobs.map((j) => (
                    <tr key={j.id} className="border-t border-line align-top">
                      <td className="py-2 pr-2">{j.concepts?.title || "—"}<div className="note">{fmtDate(j.submitted_at)}{j.error ? ` · ${j.error}` : ""}</div></td>
                      <td className="py-2 pr-2"><span className={`tag ${j.status === "completed" ? "tag-ok" : ["failed", "nsfw"].includes(j.status) ? "tag-warn" : "tag-soft"}`}>{JOB_LABEL[j.status]}</span></td>
                      <td className="py-2 pr-2 text-right whitespace-nowrap">
                        {role === "admin" ? (
                          <input className="input !w-24 !min-h-8 text-right" type="number" min="0" step="0.01" placeholder={j.est_cost != null ? `est ${Number(j.est_cost).toFixed(2)}` : "actual"}
                            defaultValue={j.confirmed_cost ?? ""} aria-label="Confirmed cost"
                            onBlur={async (e) => { const v = e.target.value === "" ? null : Number(e.target.value); await db.from("jobs").update({ confirmed_cost: v }).eq("id", j.id); }} />
                        ) : j.confirmed_cost != null ? money(j.confirmed_cost, brand?.currency) : j.est_cost != null ? `est ${money(j.est_cost, brand?.currency)}` : "—"}
                      </td>
                      <td className="py-2 text-right">{j.status === "queued" && <button className="btn btn-sm" onClick={async () => { const r = await fetch(`/api/jobs/${j.id}/cancel`, { method: "POST" }); const x = await r.json(); setMsg(r.ok ? "Cancelled." : x.error); load(); }}>Cancel</button>}</td>
                    </tr>
                  ))}</tbody>
                </table>
                {role === "admin" && <p className="note mt-2">Admins: enter the actual cost from your Higgsfield console to replace the estimate.</p>}
              </div>
            ) : <Empty>No jobs yet.</Empty>}
          </section>
        </div>
      </div>
      {sending && <SendModal concepts={approved} models={models} currency={brand?.currency || "USD"} defaultLimit={brand?.batch_limit ?? null}
        onClose={() => setSending(false)} onDone={(m) => { setSending(false); setMsg(m); load(); }} />}
    </div>
  );
}

function ConceptCard({ c, models, assets, onChange, onRegenerated }: { c: Concept; models: GenModel[]; assets: Asset[]; onChange: (v: Partial<Concept>) => void; onRegenerated: (c: Concept) => void }) {
  const [open, setOpen] = useState(false);
  const [regen, setRegen] = useState(false);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  const model = models.find((m) => m.id === c.model_id);
  const refs = c.reference_ids.map((id) => assets.find((a) => a.id === id)).filter(Boolean) as Asset[];
  async function regenerate() {
    setRegen(true); setErr("");
    const r = await fetch(`/api/concepts/${c.id}/regenerate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    const j = await r.json(); setRegen(false);
    if (!r.ok) return setErr(j.error || "Could not regenerate.");
    onRegenerated(j.concept);
  }
  const text = (k: keyof Concept, label: string, area = false) => (
    <Field label={label} full={area}>
      {area ? <textarea className="textarea" defaultValue={String(c[k] ?? "")} onBlur={(e) => onChange({ [k]: e.target.value } as Partial<Concept>)} />
        : <input className="input" defaultValue={String(c[k] ?? "")} onBlur={(e) => onChange({ [k]: e.target.value } as Partial<Concept>)} />}
    </Field>
  );
  return (
    <article className="border-t border-line py-3.5">
      <div className="flex items-start justify-between gap-3">
        <button className="text-left" onClick={() => setOpen(!open)}><b className="font-medium">{c.title}</b>
          <div className="note">{c.pillar || "No pillar"} · {c.duration_s}s · {c.aspect_ratio} · {model?.name || "no model"}</div></button>
        <span className={`tag ${c.status === "approved" ? "tag-ok" : ""}`}>{c.status === "approved" ? "Ready for generation" : "Draft"}</span>
      </div>
      <p className="font-display text-[19px] leading-snug my-1.5">“{c.hook}”</p>
      {refs.length > 0 && <div className="flex gap-1.5">{refs.slice(0, 5).map((a) => <div key={a.id} className="w-10"><Media asset={a} ratio="1/1" /></div>)}</div>}
      {open && (
        <div className="mt-3 grid gap-3 rounded-lg bg-bg p-3 sm:grid-cols-2">
          <div className="sm:col-span-2 text-sm"><span className="note block">Rationale</span>{c.rationale || "—"}</div>
          {text("visual", "Visual description", true)}
          {text("shots", "Shot direction", true)}
          {text("camera", "Camera movement")}{text("lighting", "Lighting")}
          {text("environment", "Environment")}{text("on_screen_text", "On-screen text")}
          {text("hook", "Opening hook", true)}
          {text("prompt", "Higgsfield prompt", true)}
          {model?.supports_negative !== false && text("negative_prompt", "Negative prompt", true)}
          {text("caption", "Instagram caption", true)}
          {text("audio", "Audio direction")}
          <Field label="Model"><select className="select" value={c.model_id || ""} onChange={(e) => onChange({ model_id: e.target.value })}>{models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>
          <Field label="Duration (s)"><select className="select" value={c.duration_s || ""} onChange={(e) => onChange({ duration_s: Number(e.target.value) })}>{(model?.durations.length ? model.durations : [5, 8, 10, 15]).map((d) => <option key={d} value={d}>{d}</option>)}</select></Field>
        </div>
      )}
      {err && <p className="text-sm text-warn mt-1">{err}</p>}
      <div className="mt-2.5 flex flex-wrap gap-2">
        <button className={`btn btn-sm ${c.status === "approved" ? "" : "btn-pri"}`} onClick={() => onChange({ status: c.status === "approved" ? "draft" : "approved" })}>{c.status === "approved" ? "Unapprove" : "Approve"}</button>
        <button className="btn btn-sm" disabled={regen} onClick={regenerate}>{regen ? "Regenerating…" : "Regenerate"}</button>
        <button className="btn btn-sm" onClick={() => setOpen(true)}>Edit</button>
        <button className="btn btn-sm" onClick={async () => { try { await navigator.clipboard.writeText(c.prompt); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked */ } }}>{copied ? "Copied" : "Copy prompt"}</button>
        <button className="btn btn-sm" onClick={() => onChange({ status: "rejected" })}>Discard</button>
      </div>
    </article>
  );
}

function SendModal({ concepts, models, currency, defaultLimit, onClose, onDone }: { concepts: Concept[]; models: GenModel[]; currency: string; defaultLimit: number | null; onClose: () => void; onDone: (msg: string) => void }) {
  const rows = concepts.map((c) => { const m = models.find((x) => x.id === c.model_id); return { c, m, est: m ? estimateCost(m, c.duration_s) : null }; });
  const unknown = rows.some((r) => r.est == null);
  const total = rows.reduce((s, r) => s + (r.est ?? 0), 0);
  const [limit, setLimit] = useState<string>(defaultLimit != null ? String(defaultLimit) : "");
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const over = limit !== "" && !unknown && total > Number(limit);
  async function send() {
    setBusy(true); setErr("");
    const r = await fetch("/api/jobs/submit", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ conceptIds: concepts.map((c) => c.id), confirmed: true, acknowledgeUnknownCost: ack, batchLimit: limit === "" ? null : Number(limit) }) });
    const j = await r.json(); setBusy(false);
    if (!r.ok) return setErr(j.error || "Could not send.");
    const ok = j.results.filter((x: { ok: boolean }) => x.ok).length, bad = j.results.length - ok;
    onDone(`${ok} sent to Higgsfield${bad ? `, ${bad} failed (see the jobs list)` : ""}. Videos usually take a few minutes.`);
  }
  return (
    <Modal title={`Send ${concepts.length} concept${concepts.length === 1 ? "" : "s"} to Higgsfield?`} onClose={onClose}>
      <div className="space-y-1.5 text-sm">
        {rows.map(({ c, m, est }) => (
          <div key={c.id} className="flex justify-between gap-3 border-b border-line pb-1.5"><span>{c.title}<span className="note block">{m?.name || "No model"} · {c.duration_s}s</span></span><span className="whitespace-nowrap">{est != null ? money(est, currency) : "No price"}</span></div>
        ))}
        <div className="flex justify-between pt-1 font-medium"><span>Estimated total</span><span>{unknown ? `${money(total, currency)} + unpriced` : money(total, currency)}</span></div>
      </div>
      <div className="mt-4 grid gap-3">
        <Field label={`Batch spending limit (${currency})`}><input className="input" type="number" min="0" step="0.01" value={limit} onChange={(e) => setLimit(e.target.value)} placeholder="No limit" /></Field>
        {unknown && <label className="flex gap-2 text-sm"><input type="checkbox" className="size-4 mt-0.5 accent-olive" checked={ack} onChange={(e) => setAck(e.target.checked)} />Some models have no price set. I understand the cost can't be estimated.</label>}
        {over && <Banner tone="warn">The estimate is over your batch limit.</Banner>}
        <p className="note">Estimates come from the prices you entered in Brand settings; Higgsfield's API doesn't return costs. Each concept is sent once, and failed jobs are never retried automatically.</p>
        {err && <p className="text-sm text-warn">{err}</p>}
      </div>
      <div className="mt-4 flex gap-2">
        <button className="btn btn-pri" disabled={busy || over || (unknown && !ack)} onClick={send}>{busy ? "Sending…" : "Confirm and send"}</button>
        <button className="btn" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  );
}
