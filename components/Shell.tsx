"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";
import type { Role } from "@/lib/types";

const RoleCtx = createContext<Role>("creator");
export const useRole = () => useContext(RoleCtx);

const NAV: [string, [string, string, string][]][] = [
  ["Studio", [
    ["/studio", "Dashboard", "M3 13h7V3H3zm0 8h7v-6H3zm11 0h7V11h-7zm0-18v6h7V3z"],
    ["/studio/library", "Content library", "M3 5h18v14H3zM3 15l5-5 4 4 3-3 6 6"],
    ["/studio/variations", "Variations", "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 17h6M17 14v6"],
    ["/studio/create", "Generate (AI)", "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"],
    ["/studio/review", "Review queue", "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6"],
  ]],
  ["Learn", [
    ["/studio/performance", "Performance", "M4 20V10M10 20V4M16 20v-7M22 20H2"],
    ["/studio/brand", "Brand settings", "M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z"],
  ]],
];

function Icon({ d }: { d: string }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
}

export default function Shell({ role, name, hubUrl, children }: { role: Role; name: string; hubUrl: string; children: React.ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [wsOpen, setWsOpen] = useState(false);
  useEffect(() => { setOpen(false); setWsOpen(false); }, [path]);
  const active = (href: string) => (href === "/studio" ? path === "/studio" : path.startsWith(href));
  const current = NAV.flatMap((g) => g[1]).find((n) => active(n[0]));

  const side = (
    <aside className={`fixed md:sticky top-0 z-30 h-screen w-[244px] shrink-0 overflow-y-auto bg-black text-[#f2f2ee] px-3 py-5 flex flex-col gap-0.5 transition-transform md:translate-x-0 ${open ? "translate-x-0" : "-translate-x-full"}`}>
      <div className="px-2.5 pb-4 text-[26px] font-extrabold tracking-[.2em] lowercase text-white">sova</div>
      <div className="mb-3">
        <button onClick={() => setWsOpen(!wsOpen)} aria-expanded={wsOpen} className="w-full flex items-center gap-2.5 rounded-[10px] border border-[#2a2a27] bg-[#151514] hover:bg-[#1d1d1b] px-2 py-1.5 text-left">
          <span className="grid place-items-center size-[30px] rounded-lg bg-sand text-ink font-bold text-[13px]">C</span>
          <span className="flex-1 leading-tight"><b className="block font-medium text-sm">Content Studio</b><small className="text-xs text-[#8f8f88]">Content generation</small></span>
          <Icon d={wsOpen ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} />
        </button>
        {wsOpen && (
          <div className="mt-1.5 rounded-xl border border-[#2f2f2b] bg-[#1a1a18] p-1.5" role="menu">
            <div className="px-2 pt-1.5 pb-1 text-[11px] uppercase tracking-[.06em] text-[#7d7d76]">Workspaces</div>
            {hubUrl ? (
              <a href={hubUrl} target="_blank" rel="noopener" role="menuitem" className="flex items-center gap-2.5 rounded-[10px] px-2 py-1.5 hover:bg-[#1d1d1b]">
                <span className="grid place-items-center size-[30px] rounded-lg bg-olive text-white font-bold text-[13px]">S</span>
                <span className="leading-tight"><b className="block font-medium text-sm">Strategy &amp; Growth</b><small className="text-xs text-[#8f8f88]">Opens the current hub</small></span>
              </a>
            ) : (
              <div className="px-2 py-1.5 text-xs text-[#8f8f88]">Strategy &amp; Growth moves here next. Set NEXT_PUBLIC_HUB_URL to link the current hub.</div>
            )}
            <div className="flex items-center gap-2.5 rounded-[10px] px-2 py-1.5 bg-[#20241a]">
              <span className="grid place-items-center size-[30px] rounded-lg bg-sand text-ink font-bold text-[13px]">C</span>
              <span className="leading-tight"><b className="block font-medium text-sm">Content Studio</b><small className="text-xs text-[#8f8f88]">You are here</small></span>
            </div>
          </div>
        )}
      </div>
      {NAV.map(([group, items]) => (
        <div key={group}>
          <div className="px-2.5 pt-3 pb-1 text-[11px] uppercase tracking-[.06em] text-[#7d7d76]">{group}</div>
          {items.map(([href, label, d]) => (
            <Link key={href} href={href} aria-current={active(href) ? "page" : undefined}
              className={`flex items-center gap-2.5 min-h-10 px-2.5 rounded-lg ${active(href) ? "bg-olive text-white font-medium" : "text-[#a9a9a1] hover:bg-[#1d1d1b] hover:text-white"}`}>
              <Icon d={d} /><span>{label}</span>
            </Link>
          ))}
        </div>
      ))}
      <div className="flex-1" />
      <div className="px-2.5 pt-4 text-[11px] uppercase tracking-[.06em] text-[#9a9a92]">Refined. Intentional. Timeless.</div>
      <div className="px-2.5 pt-2 text-xs text-[#8f8f88] truncate">{name} · {role === "admin" ? "Administrator" : "Content creator"}</div>
      <form action="/auth/signout" method="post" className="px-1.5 pt-1"><button className="text-xs text-[#a9a9a1] hover:text-white underline underline-offset-2">Sign out</button></form>
    </aside>
  );

  return (
    <RoleCtx.Provider value={role}>
      <div className="md:flex min-h-screen">
        {open && <div className="fixed inset-0 z-20 bg-black/30 md:hidden" onClick={() => setOpen(false)} />}
        {side}
        <div className="flex-1 min-w-0">
          <div className="md:hidden sticky top-0 z-10 flex items-center gap-2.5 bg-black text-white px-4 py-2.5">
            <button className="btn btn-sm !bg-[#1d1d1b] !border-[#333] !text-white" onClick={() => setOpen(true)} aria-label="Open menu"><Icon d="M4 7h16M4 12h16M4 17h16" /></button>
            <span className="font-semibold">{current?.[1] || "Content Studio"}</span>
          </div>
          <main className="mx-auto w-full max-w-[1320px] px-4 sm:px-8 lg:px-12 py-6 sm:py-10 pb-16">
            <div className="mb-1.5 text-xs uppercase tracking-[.06em] text-olive">SOVA Hub · Content Studio</div>
            {children}
          </main>
        </div>
      </div>
    </RoleCtx.Provider>
  );
}
