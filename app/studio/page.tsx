"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Kpi, PageHead, Empty, fmtDate } from "@/components/ui";
import { Media } from "@/components/Media";
import { money, monthStartISO } from "@/lib/cost";
import type { Asset } from "@/lib/types";

type Stats = {
  originals: number; ai: number; pending: number; approved: number; published: number;
  estMonth: number; confMonth: number; unknownCost: number; approvedMonth: number; currency: string;
  activity: { id: string; message: string; detail: string; created_at: string }[];
  waiting: { id: string; assets: Asset | null; hook: string }[];
};

export default function Dashboard() {
  const [s, setS] = useState<Stats | null>(null);
  useEffect(() => {
    const db = supabaseBrowser();
    (async () => {
      const count = async (q: PromiseLike<{ count: number | null }>) => (await q).count ?? 0;
      const [originals, ai, pending, approved, published] = await Promise.all([
        count(db.from("assets").select("id", { count: "exact", head: true }).eq("origin", "original")),
        count(db.from("assets").select("id", { count: "exact", head: true }).eq("origin", "ai")),
        count(db.from("reels").select("id", { count: "exact", head: true }).eq("status", "pending")),
        count(db.from("reels").select("id", { count: "exact", head: true }).eq("status", "approved")),
        count(db.from("reels").select("id", { count: "exact", head: true }).eq("publish_status", "published").eq("post_type", "trial")),
      ]);
      const since = monthStartISO();
      const [{ data: jobs }, { data: brand }, { data: activity }, { data: waiting }, approvedMonth] = await Promise.all([
        db.from("jobs").select("est_cost, confirmed_cost, status").gte("submitted_at", since),
        db.from("brand_profile").select("currency").eq("id", 1).single(),
        db.from("activity").select("*").order("created_at", { ascending: false }).limit(8),
        db.from("reels").select("id, hook, assets(*)").eq("status", "pending").order("created_at", { ascending: false }).limit(8),
        count(db.from("reels").select("id", { count: "exact", head: true }).eq("status", "approved").gte("reviewed_at", since)),
      ]);
      type JobCost = { est_cost: number | null; confirmed_cost: number | null; status: string };
      const billable = ((jobs || []) as JobCost[]).filter((j) => !["failed", "nsfw", "cancelled"].includes(j.status));
      setS({
        originals, ai, pending, approved, published,
        estMonth: billable.reduce((t, j) => t + Number(j.est_cost ?? 0), 0),
        confMonth: billable.reduce((t, j) => t + Number(j.confirmed_cost ?? 0), 0),
        unknownCost: billable.filter((j) => j.est_cost == null && j.confirmed_cost == null).length,
        approvedMonth, currency: brand?.currency || "USD",
        activity: activity || [],
        waiting: (waiting || []) as unknown as Stats["waiting"],
      });
    })();
  }, []);

  if (!s) return <p className="note">Loading…</p>;
  const spend = s.confMonth || s.estMonth;
  return (
    <div>
      <PageHead title={s.pending ? `${s.pending} reel${s.pending === 1 ? "" : "s"} waiting for your review` : "Your studio is clear"}
        lede="Goal: two to three extra Trial Reels a day, built from your creator's originals.">
        <Link href="/studio/create" className="btn btn-pri">New generation batch</Link>
      </PageHead>
      <div className="grid gap-3.5 grid-cols-2 lg:grid-cols-4">
        <Kpi label="Original assets" value={s.originals} sub="In the content library" />
        <Kpi label="AI-generated videos" value={s.ai} sub="All time" />
        <Kpi label="Awaiting approval" value={s.pending} sub="In the review queue" />
        <Kpi label="Approved videos" value={s.approved} sub="Ready or published" />
        <Kpi label="Published Trial Reels" value={s.published} sub="Marked as published" />
        <Kpi label="Generation spend this month" tag={s.confMonth ? "actual" : "estimate"} value={money(spend, s.currency)}
          sub={s.unknownCost ? `${s.unknownCost} job${s.unknownCost === 1 ? "" : "s"} without a price` : s.confMonth ? "Confirmed by an admin" : "From your model prices"} />
        <Kpi label="Cost per approved video" tag={s.confMonth ? "actual" : "estimate"} value={s.approvedMonth ? money(spend / s.approvedMonth, s.currency) : "—"} sub="This month" />
      </div>

      <section className="mt-8">
        <div className="flex items-center justify-between"><h2 className="h2">Waiting for review</h2><Link className="btn-link text-sm" href="/studio/review">Open review queue</Link></div>
        {s.waiting.length ? (
          <div className="mt-3 grid grid-flow-col auto-cols-[minmax(150px,180px)] gap-3.5 overflow-x-auto pb-2">
            {s.waiting.map((r) => (
              <Link key={r.id} href="/studio/review" className="block">
                <Media asset={r.assets} ratio="9/16" />
                <div className="mt-1.5 text-[13.5px] line-clamp-2">{r.assets?.title}</div>
              </Link>
            ))}
          </div>
        ) : <Empty>Nothing waiting.</Empty>}
      </section>

      <section className="card mt-8">
        <h2 className="h2 mb-1">Recent activity</h2>
        {s.activity.length ? s.activity.map((a) => (
          <div key={a.id} className="flex justify-between gap-3 border-b border-line py-2.5 last:border-0">
            <div>{a.message}<div className="note">{a.detail}</div></div><span className="note whitespace-nowrap">{fmtDate(a.created_at)}</span>
          </div>
        )) : <Empty>No activity yet. Upload content to get started.</Empty>}
      </section>
    </div>
  );
}
