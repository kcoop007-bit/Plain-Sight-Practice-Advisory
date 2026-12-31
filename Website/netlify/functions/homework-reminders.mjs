// homework-reminders.mjs: once each morning. One missed entry sends the manager one reminder; two missed in a row
// also alerts Plain Sight to call the owner. Who is late is decided by the database (homework_overview_rows).
//
// TEST MODE IS THE DEFAULT. Unless HOMEWORK_MODE is exactly "live", every email goes to HOMEWORK_TEST_TO and nobody
// else, and nothing is recorded, so going live later still sends the real one. With no test address, nothing is sent.
//
// Environment: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, BREVO_API_KEY, HOMEWORK_ALERT_TO (where the alerts go),
// HOMEWORK_MODE, HOMEWORK_TEST_TO.
import { reminder, alert, send } from "../lib/homework-email.mjs";
// The schedule is OFF until Kevin approves a daily run. To turn it on (8 or 9 AM Eastern):
// export const config = { schedule: "0 13 * * *" };
export const config = {};

async function sb(path, body, prefer) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const r = await fetch(process.env.SUPABASE_URL + "/rest/v1/" + path, { method: body ? "POST" : "GET", body: body && JSON.stringify(body),
    headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json", ...(prefer ? { Prefer: prefer } : {}) } });
  if (!r.ok) throw new Error("Supabase " + path.split("?")[0] + ": " + r.status);
  const t = await r.text(); return t ? JSON.parse(t) : null;
}

export async function run(today) {
  const env = process.env, live = env.HOMEWORK_MODE === "live", out = { reminders: 0, alerts: 0, failed: 0, mode: live ? "live" : "test" };
  if (!live && !env.HOMEWORK_TEST_TO) return out;
  const rows = await sb("rpc/homework_overview_rows", { p_today: today });
  const deliver = async (p, kind, to, m) => {
    if (!live) { to = env.HOMEWORK_TEST_TO; m = { ...m, subject: "[TEST] " + m.subject }; }
    if (!to) throw new Error("no address for " + kind);
    await send(to, m);
    if (live) await sb("homework_notices?on_conflict=user_id,session,kind", [{ user_id: p.practice_id, session: p.first_unsent, kind }], "resolution=ignore-duplicates,return=minimal");
  };
  for (const p of rows.filter((x) => x.first_unsent)) {      // a newly missed entry nobody has been written to about
    // The two emails fail separately. The alert goes first: the reminder's record is what marks this miss as handled.
    try {
      if (p.call_open) {
        const done = live && (await sb(`homework_notices?select=kind&kind=eq.call&user_id=eq.${p.practice_id}&session=eq.${p.first_unsent}`)).length;
        if (!done) { await deliver(p, "call", env.HOMEWORK_ALERT_TO, alert({ ...p, last_missed: p.first_unsent })); out.alerts++; }
      }
      await deliver(p, "reminder", p.email, reminder(p)); out.reminders++;
    } catch (e) { out.failed++; console.error("homework-reminders:", p.practice_id, String((e && e.message) || e)); }
  }
  return out;
}

export default async () => {
  const o = await run(new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }));
  return new Response(`homework (${o.mode}): ${o.reminders} reminders, ${o.alerts} alerts, ${o.failed} failed`);
};
