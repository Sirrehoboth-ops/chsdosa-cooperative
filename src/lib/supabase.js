import { createClient } from "@supabase/supabase-js";

const supabaseUrl = "https://cgwfbmkxwgrktqzyytbw.supabase.co";

const supabasePublishableKey =
  "sb_publishable__v4B5k-SGxoU0pLWmbOv9g_KnV9ST7J";

// MEMBER LOGIN — keep the existing session storage
export const supabase = createClient(
  supabaseUrl,
  supabasePublishableKey
);

// GENERAL ADMINISTRATION — separate session storage
export const adminSupabase = createClient(
  supabaseUrl,
  supabasePublishableKey,
  {
    auth: {
      storageKey: "chsdosa-admin-auth",
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  }
);