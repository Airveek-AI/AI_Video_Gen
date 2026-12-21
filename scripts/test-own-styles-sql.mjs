import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

// Shape checks of the own-styles migration (no database needed). The behaviour, including the claim owner check, is
// checked by scripts/test-own-styles.sql on a throwaway Postgres; set AIRVEEK_TEST_PG to its connection string to run
// that file from here too.
const dir = new URL("../supabase/migrations/", import.meta.url);
const name = "20261222090000_airveek_own_styles.sql";
const sql = readFileSync(new URL(name, dir), "utf8");
const code = sql.replace(/--.*$/gm, "");

test("the migration sorts after the notes migration and every earlier one", () => {
  const names = readdirSync(dir).filter((file) => file.endsWith(".sql")).sort();
  assert.ok(names.at(-1) >= name, "no migration sorts before this one"); // later migrations (corrections) may follow
  assert.ok(names.indexOf("20261221090000_airveek_notes.sql") < names.indexOf(name));
  assert.ok(sql.startsWith("begin;") && sql.trimEnd().endsWith("commit;"));
});

test("the owner check is in the create function and in the claim", () => {
  const create = code.slice(code.indexOf("function public.airveek_create_video("), code.indexOf("function public.airveek_claim_video("));
  assert.match(create, /\(t\.owner is null and t\.status = 'published'\) or \(t\.owner = p_user and t\.status <> 'archived'\)/);
  const claim = code.slice(code.indexOf("function public.airveek_claim_video("), code.indexOf("function public.airveek_claim_template_run("));
  // another user's template, pinned or by slug, is failed before the video is picked
  assert.match(claim, /t\.owner is not null and t\.owner <> v\.user_id/);
  assert.match(claim, /case when v\.template_id is not null then t\.id = v\.template_id else t\.slug = v\.style end/);
  // a waiting video (the creator's own style, unpinned) is excluded from the pick
  assert.match(claim, /and not \(v\.style ~ '\^t-' and v\.template_id is null and exists \(/);
  assert.match(claim, /Waiting for your style to be ready/);
  assert.match(claim, /Your style couldn''t be made\. Pick another style and send again\./);
  assert.match(claim, /That style isn''t available\./);
  // the old behaviours stay
  for (const part of ["'logic', tv.logic", "'chat_feel'", "'change', video.change_spec", "order by (v.parent is null), v.submitted_at, v.id"]) {
    assert.ok(claim.includes(part), part);
  }
});

test("the size limits are the approved ones", () => {
  assert.match(code, /15728640/, "a picture up to 15 MB");
  assert.match(code, /314572800/, "a video up to 300 MB");
  assert.match(code, /'t-u-' \|\| substr\(md5/, "slug t-u-<10 characters>");
});

test("own styles are never public: the list stays on team templates, and own runs publish themselves privately", () => {
  const list = code.slice(code.indexOf("function public.airveek_templates_list("), code.indexOf("function public.airveek_template_set_niches("));
  assert.match(list, /t\.status = 'published' and t\.owner is null/);
  assert.match(code, /case when tpl_owner is not null then now\(\) end/);
  assert.match(code, /status = case when status = 'archived' then status else 'published' end/);
});

test("every function is closed to signed-in users and open to the service role only", () => {
  const created = [...code.matchAll(/create (?:or replace )?function public\.(\w+)\(([^)]*)\)/g)].map((match) => ({
    name: match[1], args: match[2].split(",").map((arg) => arg.trim().split(/\s+/)[1]).filter(Boolean),
  }));
  assert.ok(created.length >= 18);
  for (const { name: fn, args } of created) {
    if (fn === "airveek_templates_list") continue;
    const signature = `public.${fn}(${args.join(", ")})`;
    assert.ok(code.includes(`revoke all on function ${signature} from public, anon, authenticated;`), `revoke ${signature}`);
    if (fn !== "airveek_niche_links_max" && fn !== "airveek_own_limits") {
      assert.ok(code.includes(`grant execute on function ${signature} to service_role;`), `grant ${signature}`);
    }
  }
  assert.ok(!/grant [^;]*\bto [^;]*\b(anon|authenticated)\b/.test(code.replace(/grant execute on function public\.airveek_templates_list\(\) to anon, authenticated, service_role;/, "")));
});

test("tables stay closed (row level security, no signed-in grants)", () => {
  assert.match(code, /alter table public\.airveek_template_niches enable row level security;/);
  assert.match(code, /alter table public\.airveek_template_niche_links enable row level security;/);
  assert.match(code, /fail_code in \('link_failed', 'link_private', 'link_too_long', 'link_not_video', 'make_failed'\)/);
  assert.match(code, /reference_kind in \('video', 'image'\)/);
  assert.match(code, /\(jpg\|png\|webp\)/);
});

test("Other stays last, the niche tables are closed, the sweep takes previews and failed styles", () => {
  assert.match(code, /case when id = 'other' then 200 else position \+ 100 end where position <= 100/);
  assert.match(code, /revoke all on public\.airveek_template_niches, public\.airveek_template_niche_links from anon, authenticated;/);
  const sweep = code.slice(code.indexOf("function public.airveek_expired_template_references("), code.indexOf("function public.airveek_create_video("));
  assert.match(sweep, /previews_removed_at/);
  assert.match(sweep, /t\.status = 'draft' and t\.live_version is null/);
  assert.match(sweep, /interval '30 days'/);
});

test("categories and industries are seeded as planned", () => {
  for (const id of ["bold", "polished", "minimal", "business", "motivational", "educational", "entertainment", "lifestyle"]) assert.ok(code.includes(`'${id}'`), id);
  for (const id of ["coaches", "creators", "ecommerce", "tech", "realestate", "fitness", "local"]) assert.ok(code.includes(`('${id}',`), id);
  assert.match(code, /raise exception 'too_many_niches'/);
});

test("behaviour on a throwaway database (only when AIRVEEK_TEST_PG is set)", { skip: !process.env.AIRVEEK_TEST_PG }, () => {
  const run = spawnSync("psql", [process.env.AIRVEEK_TEST_PG, "-v", "ON_ERROR_STOP=1", "-q", "-o", "/dev/null", "-f", new URL("./test-own-styles.sql", import.meta.url).pathname],
    { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stderr, /own styles: all checks passed/);
});

test("the later migration removes every style limit and keeps the per-template lock", () => {
  const later = readFileSync(new URL("20261226090000_airveek_no_style_limits.sql", dir), "utf8").replace(/--.*$/gm, "");
  assert.ok(later.startsWith("\nbegin;") || later.trimStart().startsWith("begin;"));
  for (const fn of ["airveek_own_limits", "airveek_own_style_start", "airveek_own_style_retry"]) assert.match(later, new RegExp(`create or replace function public\\.${fn}\\(`));
  assert.ok(!/style_limit|style_day_limit|style_busy|retry_limit/.test(later), "no limit error is raised");
  assert.ok(!/interval '24 hours'|>= 5|>= 3|>= 2/.test(later), "no count checks");
  assert.match(later, /raise exception 'no_reference'/);
  const all = readdirSync(dir).filter((file) => file.endsWith(".sql")).sort();
  assert.ok(all.indexOf("20261226090000_airveek_no_style_limits.sql") > all.indexOf("20261225090000_airveek_queue_watch.sql"));
});
