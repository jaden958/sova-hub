import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import type { Role } from "@/lib/types";

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Returns the signed-in member and their role, or throws 401/403. */
export async function requireMember(opts: { admin?: boolean } = {}) {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new HttpError(401, "Not signed in.");
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (!profile) throw new HttpError(403, "This account has no studio access.");
  const role = profile.role as Role;
  if (opts.admin && role !== "admin") throw new HttpError(403, "Only administrators can do this.");
  return { user, role, supabase };
}

export function errorResponse(e: unknown) {
  if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
  console.error(e);
  const msg = e instanceof Error ? e.message : "Unexpected error.";
  return Response.json({ error: msg }, { status: 500 });
}
