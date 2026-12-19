import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import { r2FromEnv } from "../_shared/r2.ts";
import { accountDeletionHandler, removeUserLive, removeUserLogos, removeUserObjects, removeUserProjects, templateObjects, withPreviewObjects, type StoredFile, type TemplateRow } from "./handler.ts";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const origins = new Set((Deno.env.get("AIRVEEK_CODE_ORIGINS") ?? "").split(",").map((value) => value.trim()).filter(Boolean));
const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const storage = r2FromEnv();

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
  async deleteFiles(userId) {
    await removeUserObjects([
      async (after) => {
        let query = admin.from("airveek_video_files").select("id, path, upload_id").eq("user_id", userId).order("id").limit(500);
        if (after) query = query.gt("id", after);
        const { data, error } = await query;
        if (error) throw error;
        const rows: Array<{ id: string; path: string; upload_id: string | null }> = data;
        const files: StoredFile[] = rows.map((row) => ({ id: row.id, path: row.path, uploadId: row.upload_id }));
        return files;
      },
      async (after) => {
        // Finished videos keep one result object each, plus its light preview and scene pictures; its row id is the paging key.
        let query = admin.from("airveek_videos").select("id, result_path").eq("user_id", userId)
          .not("result_path", "is", null).order("id").limit(500);
        if (after) query = query.gt("id", after);
        const { data, error } = await query;
        if (error) throw error;
        const rows: Array<{ id: string; result_path: string }> = data;
        const results: StoredFile[] = rows.map((row) => ({ id: row.id, path: row.result_path, uploadId: null }));
        return withPreviewObjects(results);
      },
      async (after) => {
        // Own styles (made from a link or a file): the reference and every version's preview, loop and poster.
        let query = admin.from("airveek_templates")
          .select("id, reference_path, reference_upload_id, airveek_template_versions(preview_path, loop_path, poster_path)")
          .eq("owner", userId).order("id").limit(100);
        if (after) query = query.gt("id", after);
        const { data, error } = await query;
        if (error) throw error;
        return templateObjects(data as TemplateRow[]);
      },
    ], storage);
    await removeUserLive(userId, storage);
    await removeUserProjects(userId, storage);
    await removeUserLogos(userId, storage);
  },
  async deleteUser(id) {
    const { error } = await admin.auth.admin.deleteUser(id, false);
    if (error) throw error;
  },
}));
