"use client";
import { useEffect } from "react";

export function PageHead({ title, lede, children }: { title: string; lede?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
      <div><h1 className="h1">{title}</h1>{lede && <p className="lede">{lede}</p>}</div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

export function Kpi({ label, value, sub, tag }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tag?: "actual" | "estimate" }) {
  return (
    <div className="card">
      <div className="flex justify-between gap-2 text-[13px] text-mute">
        <span>{label}</span>
        {tag && <span className={`tag ${tag === "actual" ? "tag-ok" : "tag-soft"}`}>{tag === "actual" ? "Confirmed" : "Estimate"}</span>}
      </div>
      <div className="font-display text-[30px] leading-tight mt-1.5 tabular-nums">{value}</div>
      {sub && <div className="text-[13px] text-mute">{sub}</div>}
    </div>
  );
}

export function Field({ label, children, full }: { label: string; children: React.ReactNode; full?: boolean }) {
  return (
    <label className={`flex flex-col gap-1 text-[13px] text-mute ${full ? "sm:col-span-2" : ""}`}>
      {label && <span>{label}</span>}
      {children}
    </label>
  );
}

export function Seg<T extends string | number>({ options, value, onChange }: { options: [T, string][]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex overflow-hidden rounded-lg border border-line bg-panel">
      {options.map(([v, l]) => (
        <button key={String(v)} type="button" onClick={() => onChange(v)}
          className={`min-h-9 px-3 text-sm ${value === v ? "bg-soft text-ink font-medium" : "text-mute"}`}>{l}</button>
      ))}
    </div>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-40 grid place-items-center p-4">
      <div className="absolute inset-0 bg-black/30" onClick={onClose} />
      <div role="dialog" aria-label={title} className="relative w-full max-w-[520px] max-h-[90vh] overflow-y-auto rounded-2xl bg-bg p-6 shadow-2xl">
        <h2 className="h2 mb-3">{title}</h2>
        {children}
      </div>
    </div>
  );
}

export function Drawer({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-40">
      <div className="absolute inset-0 bg-black/30" onClick={onClose} />
      <div role="dialog" aria-label={title} className="absolute right-0 top-0 bottom-0 w-full max-w-[760px] overflow-y-auto bg-bg border-l border-line shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-line bg-bg px-6 py-4">
          <h2 className="h2">{title}</h2><button className="btn" onClick={onClose}>Close</button>
        </div>
        <div className="px-6 py-5">{children}</div>
      </div>
    </div>
  );
}

export function Banner({ tone = "soft", children }: { tone?: "soft" | "warn"; children: React.ReactNode }) {
  return <div className={`mb-4 rounded-[10px] px-3.5 py-2.5 text-sm ${tone === "warn" ? "bg-[#f7e9df] text-warn" : "bg-soft"}`}>{children}</div>;
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="note py-6">{children}</p>;
}

export function fmtDate(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-CA", { month: "short", day: "numeric" });
}
