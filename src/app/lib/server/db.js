import "server-only";
import { createClient } from "@supabase/supabase-js";

let client;

// fetch that gives up if the other side has not started answering in time. The body may take longer (large videos).
// Clears its timer at once: AbortSignal.timeout would hold each finished request in memory until it fires.
export async function timedFetch(url, init = {}, ms = 15_000, code = "timeout") {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(Object.assign(new Error(`No answer within ${ms / 1000} s`), { code })), ms);
  try {
    return await fetch(url, { ...init, signal: init.signal ? AbortSignal.any([init.signal, ac.signal]) : ac.signal });
  } finally {
    clearTimeout(timer);
  }
}

// Service-role client: bypasses RLS. Server only; every table denies the public API roles.
export function db() {
  if (!client) {
    const url = process.env.SUPABASE_URL;
    const secret = process.env.SUPABASE_SECRET_KEY;
    if (!url || !secret) throw new Error("SUPABASE_URL and SUPABASE_SECRET_KEY must be set");
    client = createClient(url, secret, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: (input, init) => timedFetch(input, init) },
    });
  }
  return client;
}

// Awaits a query and returns its data. A database error must never look like "not found".
export async function must(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

// History row for sign-ins and user actions. A failed write is logged, never shown to the user.
export async function logActivity(action, row) {
  try {
    const { error } = await db().from("activity").insert({ action, ...row });
    if (error) throw error;
  } catch (err) {
    console.error("activity log failed:", action, err.message);
  }
}
