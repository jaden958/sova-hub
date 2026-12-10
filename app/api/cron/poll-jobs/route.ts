import { pollOpenJobs } from "@/lib/higgsfield";

export const maxDuration = 300;

/** Backup for missed webhooks. Vercel Cron calls this with "Authorization: Bearer $CRON_SECRET". */
export async function GET(req: Request) {
  if (!process.env.CRON_SECRET || req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  return Response.json({ results: await pollOpenJobs(50) });
}
