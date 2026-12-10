"use client";
import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useRole } from "@/components/Shell";
import { useSigned } from "@/components/Media";
import { Banner, Field, PageHead } from "@/components/ui";
import { REJECT_REASONS, type Brand, type GenModel } from "@/lib/types";

const TEXT: [keyof Brand, string][] = [["description", "Brand description"], ["direction", "Creative direction"], ["audience", "Target audience"], ["tone", "Tone and visual style"], ["fragrances", "Fragrance descriptions"], ["restrictions", "Content restrictions"]];

export default function BrandPage() {
  const db = supabaseBrowser();
  const admin = useRole() === "admin";
  const [b, setB] = useState<Brand | null>(null);
  const [models, setModels] = useState<GenModel[]>([]);
  const [learn, setLearn] = useState<[string, number][]>([]);
  const [saved, setSaved] = useState("");
  const [err, setErr] = useState("");
  const logos = useSigned(b?.logo_paths || []);

  const load = useCallback(async () => {
    const [{ data: brand }, { data: m }, { data: rej }] = await Promise.all([
      db.from("brand_profile").select("*").eq("id", 1).single(),
      db.from("gen_models").select("*").order("sort"),
      db.from("reels").select("reject_reasons").eq("status", "rejected"),
    ]);
    setB(brand as Brand); setModels((m as GenModel[]) || []);
    const count: Record<string, number> = {};
    ((rej || []) as { reject_reasons: string[] }[]).forEach((r) => r.reject_reasons.forEach((x) => (count[x] = (count[x] || 0) + 1)));
    setLearn(Object.entries(count).sort((a, z) => z[1] - a[1]));
  }, [db]);
  useEffect(() => { load(); }, [load]);

  async function save(v: Partial<Brand>) {
    if (!admin || !b) return;
    setB({ ...b, ...v }); setErr("");
    const { error } = await db.from("brand_profile").update({ ...v, updated_at: new Date().toISOString() }).eq("id", 1);
    if (error) setErr(error.message); else { setSaved("Saved"); setTimeout(() => setSaved(""), 1200); }
  }
  async function saveModel(id: string, v: Partial<GenModel>) {
    setModels((ms) => ms.map((m) => (m.id === id ? { ...m, ...v } : m)));
    const { error } = await db.from("gen_models").update(v).eq("id", id);
    if (error) setErr(error.message);
  }
  async function uploadLogo(f: File) {
    const path = `brand/logo-${Date.now()}-${f.name.replace(/[^\w.\-]+/g, "_")}`;
    const { error } = await db.storage.from("media").upload(path, f, { contentType: f.type });
    if (error) return setErr(error.message);
    save({ logo_paths: [...(b?.logo_paths || []), path] });
  }

  if (!b) return <p className="note">Loading…</p>;
  const num = (v: string) => (v === "" ? null : Number(v));
  return (
    <div>
      <PageHead title="Brand settings" lede="Claude reads all of this with every request. Changes take effect on the next batch.">
        {saved && <span className="tag tag-ok self-center">{saved}</span>}
      </PageHead>
      {!admin && <div className="mb-4"><Banner>Only admins can change brand settings.</Banner></div>}
      {err && <p className="mb-3 text-sm text-warn">{err}</p>}
      <fieldset disabled={!admin} className="grid gap-5 lg:grid-cols-2 items-start">
        <section className="card lg:col-span-2 grid gap-2">
          <h2 className="h2">Brand guide</h2>
          <p className="note">The full voice and creative direction guide. Claude reads it with every brief, hook and caption. Markdown is fine.</p>
          <textarea className="textarea font-mono text-[13px]" rows={16} defaultValue={b.guide || ""} onBlur={(e) => e.target.value !== (b.guide || "") && save({ guide: e.target.value })} />
        </section>

        <section className="card grid gap-3">
          <h2 className="h2">Brand profile</h2>
          {TEXT.map(([k, l]) => <Field key={k} label={l}><textarea className="textarea" defaultValue={String(b[k] ?? "")} onBlur={(e) => e.target.value !== b[k] && save({ [k]: e.target.value } as Partial<Brand>)} /></Field>)}
          <Field label="Content pillars (one per line)"><textarea className="textarea" defaultValue={b.pillars.join("\n")} onBlur={(e) => save({ pillars: e.target.value.split("\n").map((s) => s.trim()).filter(Boolean) })} /></Field>
        </section>

        <div className="grid gap-5">
          <section className="card">
            <h2 className="h2 mb-1">AI usage rules</h2>
            <p className="note mb-2">Sent to Claude with every request. Turn one off only if you've decided it no longer applies.</p>
            {b.ai_rules.map((r, i) => (
              <div key={i} className="flex items-start gap-2 border-t border-line py-2 text-sm">
                <input type="checkbox" className="size-4 mt-1 accent-olive" checked={r.on} aria-label="Rule on" onChange={(e) => save({ ai_rules: b.ai_rules.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)) })} />
                <textarea className="textarea !min-h-0 flex-1" rows={2} defaultValue={r.text} onBlur={(e) => e.target.value !== r.text && save({ ai_rules: b.ai_rules.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} />
                {admin && <button className="btn btn-sm" aria-label="Remove rule" onClick={() => save({ ai_rules: b.ai_rules.filter((_, j) => j !== i) })}>×</button>}
              </div>
            ))}
            {admin && <button className="btn btn-sm mt-2" onClick={() => save({ ai_rules: [...b.ai_rules, { text: "", on: true }] })}>Add rule</button>}
          </section>

          <section className="card">
            <h2 className="h2 mb-2">Colours and logos</h2>
            <div className="flex flex-wrap gap-2">
              {b.colours.map((c, i) => (
                <label key={i} className="flex items-center gap-1.5 rounded-lg border border-line px-2 py-1 text-sm">
                  <input type="color" value={c} onChange={(e) => setB({ ...b, colours: b.colours.map((x, j) => (j === i ? e.target.value : x)) })} onBlur={() => save({ colours: b.colours })} className="size-7 border-0 bg-transparent" />{c}
                  {admin && <button aria-label={`Remove ${c}`} onClick={(e) => { e.preventDefault(); save({ colours: b.colours.filter((_, j) => j !== i) }); }}>×</button>}
                </label>
              ))}
              {admin && <button className="btn btn-sm" onClick={() => save({ colours: [...b.colours, "#4E5A22"] })}>Add colour</button>}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              {b.logo_paths.map((p) => logos(p) && (
                <div key={p} className="relative rounded-lg border border-line bg-panel p-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={logos(p)} alt="Logo" className="h-12 w-auto" />
                  {admin && <button className="absolute -right-2 -top-2 size-6 rounded-full bg-black text-white leading-none" aria-label="Remove logo" onClick={async () => { await db.storage.from("media").remove([p]); save({ logo_paths: b.logo_paths.filter((x) => x !== p) }); }}>×</button>}
                </div>
              ))}
              {admin && <label className="btn btn-sm cursor-pointer">Upload logo<input type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && uploadLogo(e.target.files[0])} /></label>}
            </div>
            <p className="note mt-2">Reference galleries live in the Library. Pieces marked high-performing are shared with Claude as examples of what works.</p>
          </section>

          <section className="card grid gap-3 sm:grid-cols-3">
            <h2 className="h2 sm:col-span-3">Spending limits</h2>
            <Field label="Currency"><input className="input" defaultValue={b.currency} maxLength={3} onBlur={(e) => save({ currency: e.target.value.toUpperCase() || "USD" })} /></Field>
            <Field label="Monthly budget"><input className="input" type="number" min="0" step="1" defaultValue={b.monthly_budget ?? ""} placeholder="No limit" onBlur={(e) => save({ monthly_budget: num(e.target.value) })} /></Field>
            <Field label="Default batch limit"><input className="input" type="number" min="0" step="1" defaultValue={b.batch_limit ?? ""} placeholder="No limit" onBlur={(e) => save({ batch_limit: num(e.target.value) })} /></Field>
            <p className="note sm:col-span-3">Budgets are checked against your estimates and any confirmed costs. Higgsfield doesn't report costs through its API.</p>
          </section>
        </div>

        <section className="card lg:col-span-2 overflow-x-auto">
          <h2 className="h2 mb-1">Video models and prices</h2>
          <p className="note mb-3">Enter prices from your Higgsfield console in your currency. Leave blank if unknown; you'll be asked to acknowledge that before sending.</p>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-[13px] text-mute"><th className="py-2 pr-2 font-normal">On</th><th className="py-2 pr-2 font-normal">Model</th><th className="py-2 pr-2 font-normal">Endpoint</th><th className="py-2 pr-2 font-normal">Per second</th><th className="py-2 pr-2 font-normal">Per video</th><th className="py-2 font-normal">Notes</th></tr></thead>
            <tbody>{models.map((m) => (
              <tr key={m.id} className="border-t border-line align-top">
                <td className="py-2 pr-2"><input type="checkbox" className="size-4 accent-olive" checked={m.active} aria-label={`${m.name} active`} onChange={(e) => saveModel(m.id, { active: e.target.checked })} /></td>
                <td className="py-2 pr-2"><input className="input !min-w-44" defaultValue={m.name} onBlur={(e) => saveModel(m.id, { name: e.target.value })} /><div className="note mt-1">{m.kind} · {m.durations.join("/")}s</div></td>
                <td className="py-2 pr-2"><input className="input !min-w-64 font-mono text-xs" defaultValue={m.endpoint} onBlur={(e) => saveModel(m.id, { endpoint: e.target.value.replace(/^\/+/, "") })} /></td>
                <td className="py-2 pr-2"><input className="input !w-24 text-right" type="number" min="0" step="0.001" defaultValue={m.price_per_second ?? ""} onBlur={(e) => saveModel(m.id, { price_per_second: num(e.target.value) })} /></td>
                <td className="py-2 pr-2"><input className="input !w-24 text-right" type="number" min="0" step="0.01" defaultValue={m.price_per_generation ?? ""} onBlur={(e) => saveModel(m.id, { price_per_generation: num(e.target.value) })} /></td>
                <td className="py-2"><textarea className="textarea !min-h-0 !min-w-56" rows={2} defaultValue={m.notes} onBlur={(e) => saveModel(m.id, { notes: e.target.value })} /></td>
              </tr>
            ))}</tbody>
          </table>
          <p className="note mt-2">To add another Higgsfield model, insert a row in the gen_models table with its endpoint, kind and allowed durations (see the README).</p>
        </section>

        <section className="card lg:col-span-2">
          <h2 className="h2 mb-1">Rejection learnings</h2>
          <p className="note mb-2">Summarised from the review queue and sent to Claude so new briefs avoid repeat problems.</p>
          {learn.length ? learn.map(([k, n]) => (
            <div key={k} className="flex justify-between border-t border-line py-1.5 text-sm"><span>{k}</span><span className="tabular-nums">{n}</span></div>
          )) : <p className="note">No rejections yet. Reasons available: {REJECT_REASONS.join(", ")}.</p>}
        </section>
      </fieldset>
    </div>
  );
}
