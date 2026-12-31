// POST /.netlify/functions/add-login   Body: { order_id, tier }   Admin only.
// Creates the portal login for a paid order that has none, and emails the buyer the link to open it.
// The order is linked last, so if any step fails the button can simply be pressed again.
// Environment: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, BREVO_API_KEY
import crypto from "node:crypto";
import { db } from "../lib/orders.mjs";
import { createAccountLink, sendWelcomeEmail } from "../lib/welcome-email.mjs";

const json = (o, code = 200) => new Response(JSON.stringify(o), { status: code, headers: { "Content-Type": "application/json" } });
const quiet = { Prefer: "return=minimal" };
async function auth(path, opts = {}) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const r = await fetch(process.env.SUPABASE_URL + "/auth/v1/" + path, { ...opts, headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json", ...(opts.headers || {}) } });
  return { ok: r.ok, body: await r.json().catch(() => ({})) };
}

export default async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Please sign in." }, 401);
  try {
    // Who is asking is read from their own token, never from the request body.
    const me = await auth("user", { headers: { Authorization: "Bearer " + token } });
    if (!me.ok || !me.body.id) return json({ error: "Please sign in again." }, 401);
    const caller = (await db("profiles?select=role&id=eq." + me.body.id))[0];
    if (!caller || caller.role !== "admin") return json({ error: "Admins only." }, 403);

    let b; try { b = await req.json(); } catch { return json({ error: "bad JSON" }, 400); }
    const orderId = String(b.order_id || ""), tier = b.tier;
    if (!/^[0-9a-f-]{36}$/i.test(orderId)) return json({ error: "Unknown order." }, 400);
    if (!["silver", "gold"].includes(tier)) return json({ error: "Choose a package." }, 400);
    const o = (await db("memberships?select=id,email,user_id,paid_at,ship_practice&id=eq." + orderId))[0];
    if (!o) return json({ error: "Unknown order." }, 404);
    if (o.user_id) return json({ error: "This order already has a login. Open it from Accounts." }, 409);
    if (!o.paid_at) return json({ error: "Payment hasn't been received for this order." }, 409);
    const email = String(o.email || "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: "This order has no email address." }, 400);

    const find = async () => (await db("profiles?select=id,role,is_active,practice_name,account_created_at&email=ilike." + encodeURIComponent(email.replace(/[%_\\]/g, "\\$&"))))[0];
    let p = await find();
    if (p) {
      if (p.role === "admin") return json({ error: "That email is an administrator's login, so it can't be used for a client." }, 409);
      if ((await db("practice_owners?select=owner_id&owner_id=eq." + p.id)).length) return json({ error: "That email is already an owner login for another practice." }, 409);
      if (p.is_active === false) return json({ error: "That email has a deactivated login. Reactivate it from Accounts first." }, 409);
    } else {
      const made = await auth("admin/users", { method: "POST", body: JSON.stringify({ email, password: crypto.randomBytes(24).toString("hex"), email_confirm: true }) });
      p = made.ok ? await find() : null;
      if (!p) return json({ error: "That login couldn't be created." }, 502);
    }
    const set = { membership_tier: tier, is_active: true };
    if (!p.practice_name && o.ship_practice) set.practice_name = o.ship_practice;
    await db("profiles?id=eq." + p.id, { method: "PATCH", headers: quiet, body: JSON.stringify(set) });

    // Someone who already chose a password keeps it and needs no link.
    if (!p.account_created_at) {
      const link = await createAccountLink(email);
      if (!link) return json({ error: "The login was created, but the email link couldn't be made. Press the button again." }, 502);
      await sendWelcomeEmail(email, tier, link);
    }
    await db("memberships?user_id=is.null&id=eq." + orderId, { method: "PATCH", headers: quiet, body: JSON.stringify({ user_id: p.id }) });
    return json({ ok: true, user_id: p.id, emailed: !p.account_created_at });
  } catch (e) {
    console.error("add-login:", String((e && e.message) || e));
    return json({ error: "Something went wrong. Press the button again." }, 500);
  }
};
