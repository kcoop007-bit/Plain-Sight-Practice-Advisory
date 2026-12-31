// POST /.netlify/functions/stripe-webhook   (Stripe → this endpoint)
// Fires the instant a Checkout payment succeeds — independent of whether the
// client finished onboarding. It:
//   #1  creates the client's Supabase account, stamped with the tier read from
//       the actual payment amount, and records the purchase;
//   #3  emails them a branded Plain Sight welcome with a secure link to
//       create-account.html (choose a password → straight into onboarding) (sent via Brevo).
// Onboarding itself is captured on their first login (see resources.js).
//
// Required Netlify env vars:
//   STRIPE_WEBHOOK_SECRET      (whsec_… — from the Stripe webhook you create)
//   STRIPE_SECRET_KEY          (sk_live_… — to expand line items for the tier)
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
//   BREVO_API_KEY
// Optional:
//   SITE_URL                   default https://plainsightpracticeadvisory.com
//   REMINDER_FROM_EMAIL        default welcome@plainsightpracticeadvisory.com
//   REMINDER_FROM_NAME         default "Plain Sight Practice Advisory"

import crypto from "node:crypto";
import packages from "../../js/packages.js";
import { sendWelcomeEmail, createAccountLink } from "../lib/welcome-email.mjs";
import { db, recordOrder } from "../lib/orders.mjs";
import { billing } from "../lib/billing.mjs";
import { packagePaid, chargeChanged } from "../lib/package-paid.mjs";


function ok(msg) { return new Response(msg || "ok", { status: 200 }); }
function bad(code, msg) { return new Response(msg || "error", { status: code }); }

function verifyStripeSig(payload, header, secret) {
  if (!header) return false;
  const parts = {};
  header.split(",").forEach((kv) => { const i = kv.indexOf("="); if (i > 0) { const k = kv.slice(0, i); const v = kv.slice(i + 1); (parts[k] = parts[k] || []).push(v); } });
  const t = parts.t && parts.t[0];
  const v1s = parts.v1 || [];
  if (!t || !v1s.length) return false;
  const expected = crypto.createHmac("sha256", secret).update(t + "." + payload).digest("hex");
  return v1s.some((v) => { try { return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(v)); } catch { return false; } });
}

async function stripeGet(path) {
  const r = await fetch("https://api.stripe.com/v1/" + path, { headers: { Authorization: "Bearer " + process.env.STRIPE_SECRET_KEY } });
  if (!r.ok) throw new Error("Stripe " + path + ": " + r.status + " " + (await r.text()));
  return r.json();
}
function tierFromLineItems(items) {
  for (const it of items || []) { const p = it.price || {}; if (p.type === "one_time" && packages.tierOfFee(p.unit_amount)) return packages.tierOfFee(p.unit_amount); }
  for (const it of items || []) { const p = it.price || {}; if (packages.tierOfFee(p.unit_amount)) return packages.tierOfFee(p.unit_amount); }
  return null;
}
async function sb(path, opts = {}) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const r = await fetch(process.env.SUPABASE_URL + "/rest/v1/" + path, { ...opts, headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json", ...(opts.headers || {}) } });
  if (!r.ok) throw new Error("Supabase " + path + ": " + r.status + " " + (await r.text()));
  return r.status === 204 ? null : r.json();
}
async function gotrue(path, opts = {}) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const r = await fetch(process.env.SUPABASE_URL + "/auth/v1/" + path, { ...opts, headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json", ...(opts.headers || {}) } });
  const body = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, body };
}

export default async (req) => {
  const payload = await req.text();
  const sig = req.headers.get("stripe-signature");
  if (!verifyStripeSig(payload, sig, process.env.STRIPE_WEBHOOK_SECRET)) return bad(400, "bad signature");

  let event;
  try { event = JSON.parse(payload); } catch { return bad(400, "bad json"); }
  // A change of package, or of a monthly charge. An error here asks Stripe to send it again; each step is safe to repeat.
  const obj = (event.data && event.data.object) || {};
  if (/^customer\.subscription\.(updated|deleted)$/.test(event.type) || (/^checkout\.session\.(completed|async_payment_succeeded)$/.test(event.type) && (obj.metadata || {}).kind === "package")) {
    try { return ok(event.type.startsWith("customer") ? await chargeChanged(obj.id) : await packagePaid(await stripeGet("checkout/sessions/" + encodeURIComponent(obj.id)))); }
    catch (e) { console.error("stripe-webhook package:", String((e && e.message) || e)); return bad(500, "retry"); }
  }
  // A bank payment can clear days after checkout. The order already exists by then, so only the payment is marked.
  if (event.type === "checkout.session.async_payment_succeeded") {
    try { await db("memberships?paid_at=is.null&stripe_session_id=eq." + encodeURIComponent(event.data.object.id), { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ paid_at: new Date().toISOString() }) }); }
    catch (e) { console.error("stripe-webhook late payment:", String((e && e.message) || e)); return bad(500, "retry"); }
    return ok("payment marked");
  }
  if (event.type !== "checkout.session.completed") return ok("ignored");

  try {
    const sessionId = event.data.object.id;
    // Re-fetch with line items so we can read the tier from the real amounts.
    const s = await stripeGet("checkout/sessions/" + encodeURIComponent(sessionId) + "?expand[]=line_items.data.price");
    if (!(s.payment_status === "paid" || s.status === "complete")) return ok("not paid");
    const email = (s.customer_details && s.customer_details.email) || s.customer_email;
    const tier = tierFromLineItems(s.line_items && s.line_items.data);
    if (!email || !tier) return ok("missing email/tier");

    // Bronze is the book only: no implementation support, no portal, and so no
    // account at all. Creating one would leave a login that leads nowhere and a
    // profile row that every tier check downstream then has to special-case.
    // Recorded as a purchase, not provisioned as a client.
    if (tier === "bronze") {
      try { await recordOrder(s, tier); }
      catch (e) { console.error("stripe-webhook bronze order:", String((e && e.message) || e)); }
      await sendWelcomeEmail(email, tier, null, s.id);
      return ok("bronze: book only, no account provisioned");
    }

    // #1 — create the account (or reuse) and stamp the tier.
    let userId;
    const rnd = crypto.randomBytes(24).toString("hex");
    const created = await gotrue("admin/users", { method: "POST", body: JSON.stringify({ email, password: rnd, email_confirm: true }) });
    if (created.ok) {
      userId = created.body.id;
    } else {
      const rows = await sb("profiles?select=id&email=eq." + encodeURIComponent(email));
      if (rows && rows.length) userId = rows[0].id; else throw new Error("could not create or find user " + email);
    }
    // Stamp the tier + record the purchase — best-effort, so a DB hiccup (e.g.
    // a not-yet-run migration) can never block the welcome email below.
    try {
      await sb("profiles?id=eq." + userId, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ membership_tier: tier, is_active: true }) });
    } catch (e) { console.error("stripe-webhook profile patch:", String((e && e.message) || e)); }
    try { await recordOrder(s, tier, userId); }
    catch (e) { console.error("stripe-webhook order:", String((e && e.message) || e)); }

    try { await billing(userId); }   // so the monthly charge shows on their account from the first day
    catch (e) { console.error("stripe-webhook billing:", String((e && e.message) || e)); }

    // #3 — make the create-account link and send the branded welcome email.
    let actionLink = null;
    try { actionLink = await createAccountLink(email); }
    catch (e) { console.error("stripe-webhook createAccountLink:", String((e && e.message) || e)); }
    await sendWelcomeEmail(email, tier, actionLink, s.id);

    return ok("provisioned");
  } catch (e) {
    // Return 200 so Stripe doesn't hammer retries on a non-signature error we've logged;
    // the nightly reconciliation (if enabled) or manual review will catch anything missed.
    console.error("stripe-webhook:", String((e && e.message) || e));
    return ok("logged-error");
  }
};
