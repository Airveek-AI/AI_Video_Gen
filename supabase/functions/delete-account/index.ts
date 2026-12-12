import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import { accountDeletionHandler } from "./handler.ts";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const origins = new Set((Deno.env.get("AIRVEEK_CODE_ORIGINS") ?? "").split(",").map((value) => value.trim()).filter(Boolean));
const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

Deno.serve(accountDeletionHandler({
  origins,
  async getUserId(token) {
    const { data, error } = await admin.auth.getUser(token);
    if (error) {
      if (error.status && error.status >= 500) throw error;
      return null;
    }
    return data.user?.email_confirmed_at && !data.user.is_anonymous ? data.user.id : null;
  },
  async sessionIsRecent(userId, sessionId) {
    const { data, error } = await admin.rpc("airveek_recent_delete_session", { p_user: userId, p_session: sessionId });
    if (error) throw error;
    return data === true;
  },
  async deleteUser(id) {
    const { error } = await admin.auth.admin.deleteUser(id, false);
    if (error) throw error;
  },
}));
