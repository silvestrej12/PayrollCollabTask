const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabasePublishableKey = import.meta.env
  .VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

export const isSupabaseConfigured = Boolean(
  supabaseUrl && supabasePublishableKey,
);

export async function getSupabaseClient() {
  if (!isSupabaseConfigured) return null;
  const { createClient } = await import('@supabase/supabase-js');
  return createClient(supabaseUrl!, supabasePublishableKey!);
}
