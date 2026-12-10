"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Media, signedUrl } from "@/components/Media";
import { Empty, Field, Modal, PageHead, Seg } from "@/components/ui";
import { money } from "@/lib/cost";
import { MODES, REJECT_REASONS, REVIEW_CHECKS, type Asset, type Concept, type Reel } from "@/lib/types";

type Row = Reel & {
  assets: Asset | null;
  concepts: Concept | null;
  jobs: { est_cost: number | null; confirmed_cost: number | null } | null;
};
type Tab = "pending" | "approved" | "rejected";

async function download(asset: Asset) {
  const url = await signedUrl(asset.storage_path);
  if (!url) return;
  const blob = await (await fetch(url)).blob();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${(asset.title || "sova-reel").replace(/[^\w\-]+/g, "-")}.mp4`;
  a.click();
  URL.revokeObjectURL(a.href);
}

export default function Review() {
  const db = supabaseBrowser();
  const [tab, setTab] = useState<Tab>("pending");
  const [rows, setRows] = useState<Row[]>([]);
  const [counts, setCounts] = useState<Record<Tab, number>>({ pending: 0, approved: 0, rejected: 0 });
  const [refs, setRefs] = useState<Record<string, Asset>>({});
  const [models, setModels] = useState<Record<string, string>>({});
  const [currency, setCurrency] = useState("USD");
  const [sel, setSel] = useState<string[]>([]);
  const [reject, setReject] = useState<{ id: string; reasons: string[]; note: string } | null>(null);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const { data } = await db.from("reels").select("*, assets(*), concepts(*), jobs(est_cost, confirmed_cost)").eq("status", tab).order("created_at", { ascending: false }).limit(60);
    const list = (data as Row[]) || [];
    setRows(list);
    const ids = [...new Set(list.flatMap((r) => r.concepts?.reference_ids || []))];
    if (ids.length) {
      const { data: a } = await db.from("assets").select("*").in("id", ids);
      setRefs(Object.fromEntries(((a as Asset[]) || []).map((x) => [x.id, x])));
    }
    const c = await Promise.all((["pending", "approved", "rejected"] as Tab[]).map(async (t) => [t, (await db.from("reels").select("id", { count: "exact", head: true }).eq("status", t)).count ?? 0] as const));
    setCounts(Object.fromEntries(c) as Record<Tab, number>);
  }, [db, tab]);
  useEffect(() => { load(); setSel([]); }, [load]);
  useEffect(() => {
    db.from("gen_models").select("id, name").then(({ data }) => setModels(Object.fromEntries((data || []).map((m) => [m.id, m.name]))));
    db.from("brand_profile").select("currency").eq("id", 1).single().then(({ data }) => data && setCurrency(data.currency));
  }, [db]);

  const ready = (r: Row) => REVIEW_CHECKS.every((_, i) => r.checks?.[i]);
  async function patchReel(id: string, v: Partial<Reel>) {
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...v } : r)));
    await db.from("reels").update(v).eq("id", id);
  }
  async function setStatus(ids: string[], status: Tab, extra: Partial<Reel> = {}) {
    const { data: { user } } = await db.auth.getUser();
    await db.from("reels").update({ status, reviewed_by: user?.id, reviewed_at: new Date().toISOString(), ...extra }).in("id", ids);
    load();
  }
  async function regenerate(r: Row) {
    if (!r.concepts) return;
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { id, created_at, updated_at, ...rest } = r.concepts as Concept & { updated_at?: string };
    const { error } = await db.from("concepts").insert({ ...rest, status: "draft", version: (r.concepts.version || 1) + 1, title: `${r.concepts.title} (new take)` });
    setMsg(error ? error.message : "A fresh draft of this brief is in Creative Studio. Edit the prompt there, approve it and send.");
  }

  return (
    <div>
      <PageHead title="Review queue" lede="Judge each reel on the video first. Rejection reasons go back to Claude so the next batch avoids the same mistakes.">
        <Seg options={[["pending", `To review (${counts.pending})`], ["approved", `Approved (${counts.approved})`], ["rejected", `Rejected (${counts.rejected})`]]} value={tab} onChange={setTab} />
      </PageHead>
      {msg && <p className="note mb-3">{msg} {msg.startsWith("A fresh") && <Link className="btn-link" href="/studio/create">Open Creative Studio</Link>}</p>}
      {rows.length > 0 && (
        <div className="mb-2 flex flex-wrap items-center gap-2 rounded-[10px] bg-soft px-3 py-2.5 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-olive" checked={sel.length === rows.length} onChange={(e) => setSel(e.target.checked ? rows.map((r) => r.id) : [])} />Select all</label>
          {sel.length > 0 && tab === "pending" && (
            <button className="btn btn-sm btn-pri" onClick={() => { const ok = rows.filter((r) => sel.includes(r.id) && ready(r)).map((r) => r.id); const skip = sel.length - ok.length; if (ok.length) setStatus(ok, "approved"); setMsg(skip ? `${ok.length} approved; ${skip} skipped until their checklist is ticked.` : `${ok.length} approved.`); setSel([]); }}>Approve {sel.length}</button>
          )}
          {sel.length > 0 && <button className="btn btn-sm" onClick={async () => { for (const r of rows.filter((x) => sel.includes(x.id))) if (r.assets) await download(r.assets); }}>Download {sel.length}</button>}
        </div>
      )}

      <div className="grid gap-7 mt-4">
        {rows.map((r) => {
          const c = r.concepts, a = r.assets;
          const cost = r.jobs?.confirmed_cost ?? r.jobs?.est_cost;
          return (
            <article key={r.id} className="grid gap-6 border-b border-line pb-7 md:grid-cols-[minmax(0,300px)_minmax(0,1fr)]">
              <div className="relative max-w-[300px]">
                <label className="absolute z-10 left-2 top-2 rounded bg-white/85 p-1"><input type="checkbox" className="size-4 accent-olive" aria-label="Select" checked={sel.includes(r.id)} onChange={() => setSel(sel.includes(r.id) ? sel.filter((x) => x !== r.id) : [...sel, r.id])} /></label>
                <Media asset={a} ratio="9/16" play />
              </div>
              <div className="min-w-0">
                <h3 className="font-display text-[26px] leading-tight">{c?.title || a?.title}</h3>
                <div className="note">{c?.pillar || "No pillar"} · {MODES.find((m) => m.id === c?.mode)?.label || (a?.origin === "original" ? "Original" : "—")} · {c?.model_id ? models[c.model_id] : "—"} · {cost != null ? `${r.jobs?.confirmed_cost != null ? "" : "est "}${money(cost, currency)}` : "cost not recorded"}</div>
                <p className="font-display text-[19px] leading-snug my-2">“{r.hook}”</p>
                <div className="grid gap-3">
                  <Field label="Caption"><textarea className="textarea" defaultValue={r.caption} onBlur={(e) => patchReel(r.id, { caption: e.target.value })} /></Field>
                  {c && (
                    <details><summary className="cursor-pointer text-sm text-mute">Generation prompt</summary>
                      <textarea className="textarea mt-2" defaultValue={c.prompt} onBlur={(e) => db.from("concepts").update({ prompt: e.target.value }).eq("id", c.id)} />
                      <p className="note">Edits here are kept with the brief. Use Regenerate to make a new video from the edited prompt.</p>
                    </details>
                  )}
                  {(c?.reference_ids?.length ?? 0) > 0 && (
                    <div className="flex items-center gap-2"><span className="note">Source</span>{c!.reference_ids.map((id) => refs[id] && <div key={id} className="w-11"><Media asset={refs[id]} ratio="1/1" /></div>)}</div>
                  )}
                </div>

                {tab === "pending" && (
                  <div className="mt-3 grid gap-1 rounded-lg bg-soft px-3 py-2.5 text-sm">
                    <span className="note">Before approving</span>
                    {REVIEW_CHECKS.map((label, i) => (
                      <label key={label} className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-olive" checked={!!r.checks?.[i]} onChange={(e) => patchReel(r.id, { checks: { ...r.checks, [i]: e.target.checked } })} />{label}</label>
                    ))}
                  </div>
                )}
                {tab === "rejected" && r.reject_reasons.length > 0 && <p className="note mt-2">Rejected: {r.reject_reasons.join(", ")}{r.reject_note ? ` · ${r.reject_note}` : ""}</p>}

                <div className="mt-3 flex flex-wrap gap-2">
                  {tab !== "approved" && <button className="btn btn-sm btn-pri" disabled={tab === "pending" && !ready(r)} title={tab === "pending" && !ready(r) ? "Tick the checklist first" : ""} onClick={() => setStatus([r.id], "approved")}>Approve</button>}
                  {tab !== "rejected" && <button className="btn btn-sm" onClick={() => setReject({ id: r.id, reasons: [], note: "" })}>Reject</button>}
                  {c && <button className="btn btn-sm" onClick={() => regenerate(r)}>Regenerate</button>}
                  <button className="btn btn-sm" onClick={async () => { try { await navigator.clipboard.writeText(r.caption); setMsg("Caption copied."); } catch { setMsg("Copy was blocked by the browser."); } }}>Copy caption</button>
                  {a && <button className="btn btn-sm" onClick={() => download(a)}>Download</button>}
                  {a && <button className={`btn btn-sm ${a.high_performing ? "btn-pri" : ""}`} onClick={async () => { await db.from("assets").update({ high_performing: !a.high_performing }).eq("id", a.id); load(); }}>{a.high_performing ? "★ High-performing" : "Mark high-performing"}</button>}
                </div>

                {tab === "approved" && (
                  <div className="mt-4 rounded-[10px] border border-line bg-panel p-3.5">
                    <h4 className="font-medium mb-2">Publishing</h4>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Post type"><select className="select" value={r.post_type} onChange={(e) => patchReel(r.id, { post_type: e.target.value as Reel["post_type"] })}><option value="trial">Trial Reel</option><option value="regular">Regular post</option></select></Field>
                      <Field label="Status"><select className="select" value={r.publish_status} onChange={(e) => patchReel(r.id, { publish_status: e.target.value as Reel["publish_status"] })}><option value="not_published">Not published</option><option value="scheduled">Scheduled</option><option value="published">Published</option></select></Field>
                      <Field label="Suggested publish date"><input className="input" type="date" defaultValue={r.publish_date || ""} onBlur={(e) => patchReel(r.id, { publish_date: e.target.value || null })} /></Field>
                      <Field label="Suggested audio"><input className="input" defaultValue={r.suggested_audio} onBlur={(e) => patchReel(r.id, { suggested_audio: e.target.value })} /></Field>
                      <Field label="Instagram post URL" full><input className="input" placeholder="https://www.instagram.com/reel/…" defaultValue={r.instagram_url} onBlur={(e) => patchReel(r.id, { instagram_url: e.target.value })} /></Field>
                      {a?.origin === "ai" && (
                        <label className="sm:col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-olive" checked={r.ai_label} onChange={(e) => patchReel(r.id, { ai_label: e.target.checked })} />AI label added when posting (required by Instagram for realistic AI video)</label>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>
      {!rows.length && <Empty>{tab === "pending" ? "Nothing to review. Finished videos from Higgsfield appear here automatically." : "Nothing here yet."}</Empty>}

      {reject && (
        <Modal title="Why reject this reel?" onClose={() => setReject(null)}>
          <p className="note">Optional. Reasons are sent to Claude with future requests.</p>
          <div className="my-3 flex flex-wrap gap-2">
            {REJECT_REASONS.map((x) => (
              <button key={x} onClick={() => setReject({ ...reject, reasons: reject.reasons.includes(x) ? reject.reasons.filter((y) => y !== x) : [...reject.reasons, x] })}
                className={`min-h-9 rounded-full border px-3 text-[13.5px] ${reject.reasons.includes(x) ? "bg-olive border-olive text-white" : "border-line bg-panel"}`}>{x}</button>
            ))}
          </div>
          <Field label="Note"><input className="input" value={reject.note} onChange={(e) => setReject({ ...reject, note: e.target.value })} /></Field>
          <div className="mt-4 flex gap-2">
            <button className="btn btn-pri" onClick={() => { setStatus([reject.id], "rejected", { reject_reasons: reject.reasons, reject_note: reject.note }); setReject(null); }}>Reject</button>
            <button className="btn" onClick={() => setReject(null)}>Cancel</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
