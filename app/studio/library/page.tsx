"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Media } from "@/components/Media";
import { Banner, Drawer, Empty, Field, Modal, PageHead, Seg } from "@/components/ui";
import { imageThumb, videoFrames } from "@/lib/frames";
import { CATEGORIES, type Asset } from "@/lib/types";

const EXT_MIME: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", heic: "image/heic", heif: "image/heif",
  mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm",
};
/** Browsers sometimes leave file.type empty (e.g. HEIC, some MOV); fall back to the extension. */
function mimeOf(file: File): string | null {
  if (/^(image|video)\//.test(file.type)) return file.type;
  return EXT_MIME[file.name.split(".").pop()?.toLowerCase() || ""] || null;
}

type Upload = { name: string; state: "uploading" | "done" | "error"; msg?: string };

export default function Library() {
  const db = supabaseBrowser();
  const router = useRouter();
  const [assets, setAssets] = useState<Asset[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [q, setQ] = useState(""); const [cat, setCat] = useState("All"); const [coll, setColl] = useState("All");
  const [origin, setOrigin] = useState<"all" | "original" | "edit" | "ai">("all"); const [flag, setFlag] = useState<"all" | "fav" | "high">("all");
  const [sel, setSel] = useState<string[]>([]);
  const [open, setOpen] = useState<Asset | null>(null);
  const [drag, setDrag] = useState(false);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [confirmDel, setConfirmDel] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const { data } = await db.from("assets").select("*").order("created_at", { ascending: false }).limit(1000);
    setAssets((data as Asset[]) || []);
    setLoaded(true);
  }, [db]);
  useEffect(() => { load(); }, [load]);

  const collections = useMemo(() => [...new Set(assets.map((a) => a.collection).filter(Boolean))] as string[], [assets]);
  const list = assets.filter((a) =>
    (cat === "All" || a.category === cat) && (coll === "All" || a.collection === coll) && (origin === "all" || a.origin === origin) &&
    (flag === "all" || (flag === "fav" ? a.favourite : a.high_performing)) &&
    (!q || `${a.title} ${a.tags.join(" ")} ${a.description}`.toLowerCase().includes(q.toLowerCase())));

  async function addFiles(files: FileList | File[]) {
    // Copy first: the input's FileList is live and is emptied when the input is reset.
    const list = Array.from(files);
    if (!list.length) return;
    const { data: { user } } = await db.auth.getUser();
    for (const file of list) {
      const name = file.name;
      const type = mimeOf(file);
      if (!type) {
        setUploads((u) => [...u, { name, state: "error", msg: "not a photo or video this app can read (use JPG, PNG, WebP, HEIC, MP4 or MOV)" }]);
        continue;
      }
      setUploads((u) => [...u, { name, state: "uploading" }]);
      const mark = (state: Upload["state"], msg?: string) => setUploads((u) => u.map((x) => (x.name === name ? { ...x, state, msg } : x)));
      try {
        const id = crypto.randomUUID();
        const safe = name.replace(/[^\w.\-]+/g, "_");
        const base = `originals/${id}`;
        const isVideo = type.startsWith("video");
        const up = await db.storage.from("media").upload(`${base}/${safe}`, file, { contentType: type });
        if (up.error) throw up.error;
        let thumb_path: string | null = null, frame_paths: string[] = [], duration_s: number | null = null, width: number | null = null, height: number | null = null;
        try {
          if (isVideo) {
            const f = await videoFrames(file);
            duration_s = f.duration; width = f.width; height = f.height;
            await db.storage.from("media").upload(`${base}/thumb.jpg`, f.thumb, { contentType: "image/jpeg" });
            thumb_path = `${base}/thumb.jpg`;
            for (const [i, b] of f.frames.entries()) {
              await db.storage.from("media").upload(`${base}/frame-${i + 1}.jpg`, b, { contentType: "image/jpeg" });
              frame_paths.push(`${base}/frame-${i + 1}.jpg`);
            }
          } else {
            const t = await imageThumb(file);
            width = t.width; height = t.height;
            await db.storage.from("media").upload(`${base}/thumb.jpg`, t.thumb, { contentType: "image/jpeg" });
            thumb_path = `${base}/thumb.jpg`;
          }
        } catch (e) {
          mark("done", e instanceof Error ? `Saved, but no preview: ${e.message}` : "Saved without preview");
        }
        const { error } = await db.from("assets").insert({
          id, kind: isVideo ? "video" : "image", origin: "original", title: name.replace(/\.[^.]+$/, ""),
          category: "Lifestyle", storage_path: `${base}/${safe}`, thumb_path, frame_paths, mime: type,
          size_bytes: file.size, duration_s, width, height, created_by: user?.id,
        });
        if (error) throw error;
        setUploads((u) => u.map((x) => (x.name === name && x.state === "uploading" ? { ...x, state: "done" } : x)));
      } catch (e) {
        mark("error", e instanceof Error ? e.message : "Upload failed");
      }
    }
    await load();
  }

  async function patch(ids: string[], values: Partial<Asset>) {
    await db.from("assets").update(values).in("id", ids);
    setAssets((a) => a.map((x) => (ids.includes(x.id) ? { ...x, ...values } : x)));
    if (open && ids.includes(open.id)) setOpen({ ...open, ...values });
  }

  async function remove() {
    const doomed = assets.filter((a) => sel.includes(a.id));
    const paths = doomed.flatMap((a) => [a.storage_path, a.thumb_path, ...a.frame_paths, ...(a.timeline || []).map((f) => f.path)].filter(Boolean) as string[]);
    if (paths.length) await db.storage.from("media").remove(paths);
    await db.from("assets").delete().in("id", sel);
    setSel([]); setConfirmDel(false); load();
  }

  const toggle = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const active = uploads.filter((u) => u.state === "uploading").length;

  return (
    <div>
      <PageHead title="Content library" lede="Your creator's originals, product imagery and references, alongside every AI-generated variation and the source it came from.">
        <button className="btn btn-pri" onClick={() => fileRef.current?.click()}>Upload</button>
        <input ref={fileRef} type="file" multiple accept="image/*,video/*,.heic,.heif,.mov,.mp4,.m4v" hidden onChange={(e) => { const picked = Array.from(e.target.files || []); e.target.value = ""; addFiles(picked); }} />
      </PageHead>

      <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); addFiles(e.dataTransfer.files); }}
        className={`rounded-xl border-[1.5px] border-dashed p-6 text-center text-mute ${drag ? "border-olive bg-soft" : "border-line bg-panel"}`}>
        Drop videos and photos here, or <button className="btn-link" onClick={() => fileRef.current?.click()}>choose files</button>. Large files upload straight to storage.
      </div>
      {uploads.length > 0 && (
        <div className="mt-3 text-sm space-y-1">
          {active > 0 && <p className="note">Uploading {active} file{active === 1 ? "" : "s"}… keep this tab open until it finishes.</p>}
          {uploads.filter((u) => u.state === "error" || u.msg).slice(-5).map((u) => (
            <p key={u.name} className={u.state === "error" ? "text-warn" : "note"}>{u.name}: {u.msg || "failed"}</p>
          ))}
        </div>
      )}

      <div className="mt-5 flex flex-wrap gap-2.5 items-center">
        <input className="input !w-auto flex-[2_1_220px]" type="search" placeholder="Search titles, tags, notes" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search library" />
        <select className="select !w-auto" value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category"><option>All</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
        <select className="select !w-auto" value={coll} onChange={(e) => setColl(e.target.value)} aria-label="Collection"><option value="All">All collections</option>{collections.map((c) => <option key={c}>{c}</option>)}</select>
        <Seg options={[["all", "All"], ["original", "Original"], ["edit", "Edits"], ["ai", "AI"]]} value={origin} onChange={setOrigin} />
        <Seg options={[["all", "Any"], ["fav", "Favourites"], ["high", "High-performing"]]} value={flag} onChange={setFlag} />
      </div>

      {sel.length > 0 && (
        <div className="mt-3.5 flex flex-wrap items-center gap-2 rounded-[10px] bg-soft px-3 py-2.5">
          <span className="text-sm">{sel.length} selected</span>
          <button className="btn btn-sm btn-pri" onClick={() => router.push(`/studio/variations?src=${sel.join(",")}`)}>Make variations</button>
          <button className="btn btn-sm" onClick={() => router.push(`/studio/create?refs=${sel.join(",")}`)}>Use in Generate (AI)</button>
          <button className="btn btn-sm" onClick={() => patch(sel, { favourite: true })}>Favourite</button>
          <button className="btn btn-sm" onClick={() => patch(sel, { high_performing: true })}>Mark high-performing</button>
          <select className="select !w-auto !min-h-8 text-sm" defaultValue="" onChange={(e) => { if (e.target.value) patch(sel, { category: e.target.value }); e.target.value = ""; }} aria-label="Set category">
            <option value="">Set category…</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
          <button className="btn btn-sm" onClick={() => setConfirmDel(true)}>Delete</button>
          <button className="btn btn-sm" onClick={() => setSel([])}>Clear</button>
        </div>
      )}

      <div className="mt-6 grid gap-x-4 gap-y-6 grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(190px,1fr))]">
        {list.map((a) => (
          <div key={a.id} className="relative">
            <button onClick={() => toggle(a.id)} aria-label={`${sel.includes(a.id) ? "Deselect" : "Select"} ${a.title}`}
              className={`absolute z-10 left-2 top-2 size-7 rounded-full border-[1.5px] text-sm text-white ${sel.includes(a.id) ? "bg-olive border-olive" : "bg-black/25 border-white"}`}>{sel.includes(a.id) ? "✓" : ""}</button>
            <button className="block w-full text-left" onClick={() => setOpen(a)}>
              <Media asset={a} className={sel.includes(a.id) ? "outline-[3px] outline outline-olive outline-offset-2" : ""} />
              <div className="pt-2 leading-snug">
                <b className="block font-medium text-[14.5px] truncate">{a.title || "Untitled"}</b>
                <span className="text-[12.5px] text-mute">{a.category || "Uncategorised"}{a.favourite ? " · ★" : ""}{a.high_performing ? " · High-performing" : ""}</span>
              </div>
            </button>
          </div>
        ))}
      </div>
      {loaded && !list.length && <Empty>{assets.length ? "No content matches these filters." : "Your library is empty. Upload your creator's videos and product photos to begin."}</Empty>}

      {open && <AssetDrawer asset={open} all={assets} onClose={() => setOpen(null)} onPatch={(v) => patch([open.id], v)} />}
      {confirmDel && (
        <Modal title={`Delete ${sel.length} item${sel.length === 1 ? "" : "s"}?`} onClose={() => setConfirmDel(false)}>
          <p>The files are removed from storage and can't be recovered. AI videos generated from them keep their own copies.</p>
          <div className="mt-4 flex gap-2"><button className="btn !text-warn" onClick={remove}>Delete permanently</button><button className="btn" onClick={() => setConfirmDel(false)}>Cancel</button></div>
        </Modal>
      )}
    </div>
  );
}

function AssetDrawer({ asset, all, onClose, onPatch }: { asset: Asset; all: Asset[]; onClose: () => void; onPatch: (v: Partial<Asset>) => void }) {
  const [draft, setDraft] = useState(asset);
  useEffect(() => setDraft(asset), [asset]);
  const save = (k: keyof Asset, v: unknown) => { setDraft({ ...draft, [k]: v }); onPatch({ [k]: v } as Partial<Asset>); };
  const variations = all.filter((a) => a.source_asset_ids?.includes(asset.id));
  const sources = all.filter((a) => asset.source_asset_ids?.includes(a.id));
  return (
    <Drawer title={asset.title || "Untitled"} onClose={onClose}>
      <div className="max-w-[340px]"><Media asset={asset} ratio={asset.kind === "video" ? "9/16" : "4/5"} play /></div>
      {asset.origin === "original" && asset.kind === "video" && !asset.frame_paths.length && (
        <Banner tone="warn">No frames were read from this video, so Claude can only use its title and notes. Re-upload as MP4 (H.264) to fix.</Banner>
      )}
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <Field label="Title"><input className="input" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} onBlur={(e) => save("title", e.target.value)} /></Field>
        <Field label="Category"><select className="select" value={draft.category || ""} onChange={(e) => save("category", e.target.value)}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Collection"><input className="input" value={draft.collection || ""} onChange={(e) => setDraft({ ...draft, collection: e.target.value })} onBlur={(e) => save("collection", e.target.value || null)} /></Field>
        <Field label="Tags (comma separated)"><input className="input" defaultValue={draft.tags.join(", ")} onBlur={(e) => save("tags", e.target.value.split(",").map((t) => t.trim()).filter(Boolean))} /></Field>
        <Field label="Notes for Claude" full><textarea className="textarea" placeholder="What happens, the mood, why it works" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} onBlur={(e) => save("description", e.target.value)} /></Field>
        <div className="flex gap-4 text-sm sm:col-span-2">
          <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-olive" checked={draft.favourite} onChange={(e) => save("favourite", e.target.checked)} />Favourite</label>
          <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-olive" checked={draft.high_performing} onChange={(e) => save("high_performing", e.target.checked)} />High-performing</label>
          <span className="tag">{asset.origin === "ai" ? "AI-generated" : "Original"}</span>
        </div>
      </div>
      {asset.origin === "original" ? (
        <section className="mt-6">
          <h3 className="font-medium mb-2">Generated from this ({variations.length})</h3>
          {variations.length ? <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">{variations.map((v) => <Media key={v.id} asset={v} ratio="9/16" />)}</div> : <p className="note">No AI variations yet.</p>}
        </section>
      ) : (
        <section className="mt-6">
          <h3 className="font-medium mb-2">Sources</h3>
          {sources.length ? <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">{sources.map((v) => <Media key={v.id} asset={v} ratio="1/1" />)}</div> : <p className="note">Generated from the brand profile alone.</p>}
        </section>
      )}
    </Drawer>
  );
}
