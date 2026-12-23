import { createClient } from "@supabase/supabase-js";
import type { Database } from "./types";

function isNewSupabaseApiKey(value: string): boolean {
  return value.startsWith("sb_publishable_") || value.startsWith("sb_secret_");
}

function createSupabaseFetch(supabaseKey: string): typeof fetch {
  return (input, init) => {
    const headers = new Headers(
      typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined
    );

    if (init?.headers) {
      new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    }

    if (isNewSupabaseApiKey(supabaseKey) && headers.get("Authorization") === `Bearer ${supabaseKey}`) {
      headers.delete("Authorization");
    }

    headers.set("apikey", supabaseKey);
    return fetch(input, { ...init, headers });
  };
}

function createSupabaseClient() {
  const envUrl =
    (typeof import.meta !== "undefined" && (import.meta as any).env?.VITE_SUPABASE_URL) ||
    (typeof process !== "undefined" && process.env?.["SUPABASE_URL"]);

  const envKey =
    (typeof import.meta !== "undefined" &&
      ((import.meta as any).env?.VITE_SUPABASE_PUBLISHABLE_KEY ||
        (import.meta as any).env?.VITE_SUPABASE_ANON_KEY)) ||
    (typeof process !== "undefined" &&
      (process.env?.["SUPABASE_PUBLISHABLE_KEY"] || process.env?.["SUPABASE_ANON_KEY"]));

  const supabaseUrl = typeof envUrl === "string" ? envUrl.trim() : "";
  const supabaseKey = typeof envKey === "string" ? envKey.trim() : "";

  if (!supabaseUrl || !supabaseKey) {
    throw new Error(
      "Supabase client requires VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in environment."
    );
  }

  return createClient<Database>(supabaseUrl, supabaseKey, {
    global: {
      fetch: createSupabaseFetch(supabaseKey),
    },
    auth: {
      storage: typeof window !== "undefined" ? localStorage : undefined,
      persistSession: true,
      autoRefreshToken: true,
    },
  });
}

function createSafeChannel(name: string) {
  const channel = {
    name,
    on: () => channel,
    subscribe: (callback?: (status: string, err?: any) => void) => {
      if (typeof callback === "function") {
        setTimeout(() => callback("SUBSCRIBED"), 0);
      }
      return channel;
    },
    unsubscribe: () => Promise.resolve("ok"),
  };
  return channel;
}

let _supabase: ReturnType<typeof createSupabaseClient> | undefined;

export const supabase = new Proxy({} as ReturnType<typeof createSupabaseClient>, {
  get(_, prop, receiver) {
    if (prop === "channel") {
      return (name: string) => createSafeChannel(name);
    }
    if (prop === "removeChannel" || prop === "removeAllChannels") {
      return () => Promise.resolve("ok");
    }
    if (!_supabase) _supabase = createSupabaseClient();
    return Reflect.get(_supabase, prop, receiver);
  },
});
