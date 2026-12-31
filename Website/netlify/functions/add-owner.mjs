// POST /.netlify/functions/add-owner   Body: { practice_id, email }   Admin only.
// Gives a practice's owner their own login, linked to the practice, and emails it to them.
// Environment: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, BREVO_API_KEY
import crypto from "node:crypto";
import { createAccountLink } from "../lib/welcome-email.mjs";
import { ownerInvite, send } from "../lib/homework-email.mjs";

const json = (o, code = 200) => new Response(JSON.stringify(o), { status: code, headers: { "Content-Type": "application/json" } });
async function api(path, opts = {}) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const r = await fetch(process.env.SUPABASE_URL + path, { ...opts, headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json", ...(opts.headers || {}) } });
  const t = await r.text(); let body = null; try { body = t ? JSON.parse(t) : null; } catch { /* not JSON */ }
  return { ok: r.ok, status: r.status, body };
}
async function must(path, opts) { const r = await api(path, opts); if (!r.ok) throw new Error(path.split("?")[0] + ": " + r.status); return r.body; }

export default async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Please sign in." }, 401);
  try {
    // Who is asking is read from their own token, never from the request body.
    const me = await api("/auth/v1/user", { headers: { Authorization: "Bearer " + token } });
    if (!me.ok || !me.body || !me.body.id) return json({ error: "Please sign in again." }, 401);
    const caller = await must("/rest/v1/profiles?select=role&id=eq." + me.body.id);
    if (!caller[0] || caller[0].role !== "admin") return json({ error: "Admins only." }, 403);

    let b; try { b = await req.json(); } catch { return json({ error: "bad JSON" }, 400); }
    const email = String(b.email || "").trim().toLowerCase(), pid = String(b.practice_id || "");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: "Enter a valid email address." }, 400);
    if (!/^[0-9a-f-]{36}$/i.test(pid)) return json({ error: "Unknown practice." }, 400);
    const pr = (await must("/rest/v1/profiles?select=id,email,practice_name,membership_tier,client_type,role&id=eq." + pid))[0];
    if (!pr || pr.role === "admin" || !["silver", "gold"].includes(pr.membership_tier)) return json({ error: "Only a Silver or Gold practice can have an owner login." }, 400);

    // An email that already has an account is only allowed when it is this practice's owner (so the email can be sent again).
    const had = (await must("/rest/v1/profiles?select=id&email=ilike." + encodeURIComponent(email.replace(/[%_\\]/g, "\\$&"))))[0];
    if (had) {
      const l = await must("/rest/v1/practice_owners?select=practice_id&owner_id=eq." + had.id);
      if (!l[0] || l[0].practice_id !== pid) return json({ error: "That email already has an account. Use a different one for the owner." }, 409);
    } else {
      const made = await api("/auth/v1/admin/users", { method: "POST", body: JSON.stringify({ email, password: crypto.randomBytes(24).toString("hex"), email_confirm: true }) });
      if (!made.ok || !made.body || !made.body.id) return json({ error: "That login couldn't be created. The email may already be in use." }, 409);
      // Linked before it is given a tier, so a failure in between never leaves a login that looks like a practice of its own.
      await must("/rest/v1/practice_owners", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify([{ owner_id: made.body.id, practice_id: pid }]) });
    }
    const id = had ? had.id : (await must("/rest/v1/profiles?select=id&email=eq." + encodeURIComponent(email)))[0].id;
    await must("/rest/v1/profiles?id=eq." + id, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ membership_tier: pr.membership_tier, client_type: pr.client_type, practice_name: pr.practice_name, is_active: true }) });
    const link = await createAccountLink(email);
    if (!link) return json({ error: "The login was created, but the email link couldn't be made. Press the button again." }, 502);
    await send(email, ownerInvite(pr.practice_name, link));
    return json({ ok: true, message: "Owner login created. We've emailed them a link to choose a password." });
  } catch (e) {
    console.error("add-owner:", String((e && e.message) || e));
    return json({ error: "Something went wrong. Press the button again." }, 500);
  }
};
