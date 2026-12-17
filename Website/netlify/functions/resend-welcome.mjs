// POST /.netlify/functions/resend-welcome   Body: { email }
//
// Used by create-account.html when a welcome link has expired or was already
// used. Sends a fresh branded welcome email with a new create-account link —
// but only to a Silver/Gold client who has never signed in. Anyone who has
// already created their account uses "Forgot password?" on the login page.
//
// Always answers the same way, whether or not the email matched, so the form
// cannot be used to find out who is a client.
//
// Required Netlify env vars: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, BREVO_API_KEY

import { sendWelcomeEmail, createAccountLink } from "../lib/welcome-email.mjs";

const SAME_ANSWER = { ok: true, message: "If that email belongs to a new Plain Sight client account, a fresh link is on its way." };
function json(o, code = 200) { return new Response(JSON.stringify(o), { status: code, headers: { "Content-Type": "application/json" } }); }

async function admin(base, path) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const r = await fetch(process.env.SUPABASE_URL + base + path, { headers: { apikey: key, Authorization: "Bearer " + key } });
  if (!r.ok) throw new Error(base + path + ": " + r.status);
  return r.json();
}

export default async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  let email;
  try { email = String((await req.json()).email || "").trim().toLowerCase(); } catch { return json({ error: "bad JSON" }, 400); }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: "Enter a valid email address." }, 400);

  try {
    const rows = await admin("/rest/v1/", "profiles?select=id,membership_tier,is_active&email=ilike." + encodeURIComponent(email.replace(/[%_\\]/g, "\\$&")));
    const p = rows && rows[0];
    if (!p || p.is_active === false || !["silver", "gold"].includes(p.membership_tier)) return json(SAME_ANSWER);
    const user = await admin("/auth/v1/", "admin/users/" + p.id);
    if (user && user.last_sign_in_at) return json(SAME_ANSWER);   // account already created
    const link = await createAccountLink(email);
    if (link) await sendWelcomeEmail(email, p.membership_tier, link);
  } catch (e) {
    console.error("resend-welcome:", String((e && e.message) || e));
  }
  return json(SAME_ANSWER);
};
