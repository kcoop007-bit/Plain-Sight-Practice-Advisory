// reminder-dispatch.mjs: sends the reminders that are due. When, and what each says, comes from js/reminder-schedule.js
// and js/reminder-templates.js, the same files the Reminders page reads.
//
// A reminder goes out only if the practice still has the portal, the reminder isn't paused, and the session that teaches
// it has been held. The log row is written first and is unique for each reminder and day, so nobody gets a second copy.
//
// TEST MODE IS THE DEFAULT. Unless REMINDERS_MODE is exactly "live", every email goes to REMINDERS_TEST_TO and nothing is
// recorded. With no test address, nothing is sent.
//
// Environment: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, BREVO_API_KEY, REMINDERS_MODE, REMINDERS_TEST_TO.
import S from "../../js/reminder-schedule.js";
import A from "../../js/access-logic.js";
import { build, ics } from "../lib/reminder-email.mjs";
import { applyDue } from "../lib/billing.mjs";
import { send } from "../lib/homework-email.mjs";
// The schedule is OFF until Kevin approves it. Reminders can be set to any quarter hour, so it runs every 15 minutes:
// export const config = { schedule: "*/15 * * * *" };
export const config = {};

async function sb(path, method = "GET", body, prefer) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const r = await fetch(process.env.SUPABASE_URL + "/rest/v1/" + path, { method, body: body && JSON.stringify(body),
    headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json", ...(prefer ? { Prefer: prefer } : {}) } });
  if (!r.ok) throw new Error("Supabase " + path.split("?")[0] + ": " + r.status);
  const t = await r.text(); return t ? JSON.parse(t) : null;
}
async function all(path) {   // the database returns at most 1,000 rows at a time
  const out = []; for (let n = 0; ; n += 1000) { const rows = await sb(`${path}&limit=1000&offset=${n}`); out.push(...rows); if (rows.length < 1000) return out; }
}

export async function run(now) {
  const env = process.env, live = env.REMINDERS_MODE === "live", out = { sent: 0, waiting: 0, failed: 0, mode: live ? "live" : "test" };
  if (!live && !env.REMINDERS_TEST_TO) return out;
  const due = (await all("reminders?active=eq.true&select=*&order=id")).filter((r) => S.isDue(r, now, live ? 60 : 15));
  if (!due.length) return out;
  const who = {}, held = {}, today = now.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  (await all("profiles?select=id,email,role,membership_tier,is_active&order=id")).forEach((p) => { who[p.id] = p; });
  const library = (await sb("resources?select=title")).map((x) => x.title);
  const taught = async (id, n) => { held[id] = held[id] || sb("rpc/homework_rows", "POST", { p: id, p_today: today }); return (await held[id]).some((h) => h.session === n && h.held_on && h.held_on < today); };
  const one = async (r) => {
    let row = null;
    try {
      const p = who[r.user_id]; if (!p || !A.canAccessPortal(p)) return;
      if (r.starts_after && !(await taught(r.user_id, r.starts_after))) { out.waiting++; return; }
      if (live) { row = (await sb("reminder_log?on_conflict=reminder_id,sent_for", "POST", [{ reminder_id: r.id, sent_for: today, status: "sent" }], "resolution=ignore-duplicates,return=representation"))[0]; if (!row) return; }
      const m = build(r, library); if (!live) m.subject = "[TEST] " + m.subject;
      if (r.channel === "calendar" || r.channel === "both") m.attachment = [{ name: "reminder.ics", content: Buffer.from(ics(r, S.partsInTZ(now, "America/New_York"))).toString("base64") }];
      await send(live ? r.target_email || p.email : env.REMINDERS_TEST_TO, m); out.sent++;
    } catch (e) {
      out.failed++; const detail = String((e && e.message) || e); console.error("reminder-dispatch:", r.id, detail);
      // Free the day again, so the next run tries once more.
      if (row) await sb("reminder_log?id=eq." + row.id, "PATCH", { status: "error", detail, sent_for: null }, "return=minimal").catch(() => {});
    }
  };
  for (let i = 0; i < due.length; i += 10) await Promise.all(due.slice(i, i + 10).map(one));
  return out;
}

export default async () => {
  await applyDue().catch((e) => console.error("reminder-dispatch:", String((e && e.message) || e)));   // package changes whose day has come
  try { const o = await run(new Date()); return new Response(`reminders (${o.mode}): ${o.sent} sent, ${o.waiting} waiting for a session, ${o.failed} failed`); }
  catch (e) { console.error("reminder-dispatch:", String((e && e.message) || e)); return new Response("error", { status: 500 }); }
};
