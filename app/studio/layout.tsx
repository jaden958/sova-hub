import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import Shell from "@/components/Shell";
import type { Role } from "@/lib/types";

export default async function StudioLayout({ children }: { children: React.ReactNode }) {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("profiles").select("role, full_name").eq("id", user.id).single();
  if (!profile) {
    return (
      <main className="min-h-screen grid place-items-center p-6 text-center">
        <div><h1 className="h1">No studio access</h1><p className="lede mx-auto">This account exists but has no studio profile. Ask an administrator to add you.</p></div>
      </main>
    );
  }
  return (
    <Shell role={profile.role as Role} name={profile.full_name || user.email || ""} hubUrl={process.env.NEXT_PUBLIC_HUB_URL || ""}>
      {children}
    </Shell>
  );
}
