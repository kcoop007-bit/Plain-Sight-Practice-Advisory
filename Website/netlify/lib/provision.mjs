// Opens the portal for an order that has no login yet. Used by the Accounts page and by the payment webhook.
// The order is linked last, so if any step fails the whole thing can simply be run again.
import crypto from "node:crypto";
import { db } from "./orders.mjs";
import { createAccountLink, sendWelcomeEmail } from "./welcome-email.mjs";

const quiet = { Prefer: "return=minimal" };
export const ORDER_COLS = "id,email,user_id,paid_at,ship_practice,tier";
export const findProfile = async (email) => (await db("profiles?select=id,email,role,is_active,practice_name,account_created_at&email=ilike." + encodeURIComponent(email.replace(/[%_\\]/g, "\\$&"))))[0];

// Why this order can't have a login, or null when it can.
export async function whyNot(o) {
  if (!o) return { code: 404, error: "Unknown order." };
  if (o.user_id) return { code: 409, error: "This order already has a login. Open it from Accounts." };
  if (!o.paid_at) return { code: 409, error: "Payment hasn't been received for this order." };
  const email = String(o.email || "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { code: 400, error: "This order has no email address." };
  const p = await findProfile(email);
  if (!p) return null;
  if (p.role === "admin") return { code: 409, error: "That email is an administrator's login, so it can't be used for a client." };
  if ((await db("practice_owners?select=owner_id&owner_id=eq." + p.id)).length) return { code: 409, error: "That email is already an owner login for another practice." };
  if (p.is_active === false) return { code: 409, error: "That email has a deactivated login. Reactivate it from Accounts first." };
  return null;
}

export async function openPortal(o, tier) {
  const no = await whyNot(o); if (no) return no;
  const email = o.email.trim().toLowerCase(); let p = await findProfile(email);
  if (!p) {
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const r = await fetch(process.env.SUPABASE_URL + "/auth/v1/admin/users", { method: "POST", headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: crypto.randomBytes(24).toString("hex"), email_confirm: true }) });
    p = r.ok ? await findProfile(email) : null;
    if (!p) return { code: 502, error: "That login couldn't be created." };
  }
  const set = { membership_tier: tier, is_active: true };
  if (!p.practice_name && o.ship_practice) set.practice_name = o.ship_practice;
  await db("profiles?id=eq." + p.id, { method: "PATCH", headers: quiet, body: JSON.stringify(set) });
  // Someone who already chose a password keeps it and needs no link.
  if (!p.account_created_at) {
    const link = await createAccountLink(email);
    if (!link) return { code: 502, error: "The login was created, but the email link couldn't be made. Press the button again." };
    await sendWelcomeEmail(email, tier, link);
  }
  await db("memberships?user_id=is.null&id=eq." + o.id, { method: "PATCH", headers: quiet, body: JSON.stringify({ user_id: p.id }) });
  return { user_id: p.id, emailed: !p.account_created_at };
}
