import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/supabase/env";
import { createBrowserClient } from "@supabase/ssr";

let client: ReturnType<typeof createBrowserClient> | null = null;

/** Browser Supabase client (anon key + the signed-in user's session). RLS applies. */
export function supabaseBrowser() {
  if (!client) {
    client = createBrowserClient(
      SUPABASE_URL,
      SUPABASE_ANON_KEY,
    );
  }
  return client;
}
