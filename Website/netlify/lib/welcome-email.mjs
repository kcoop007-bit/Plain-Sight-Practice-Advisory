// Shared by stripe-webhook.mjs and resend-welcome.mjs.
//
// The welcome link opens /create-account.html carrying the recovery token as a
// token_hash. The page verifies it only when the client presses "Create account",
// so an email scanner that pre-opens links cannot use the one-time token up
// before the client does (the old link went through Supabase's /verify, which
// spends the token on the first GET and then lands on reset-password.html).

import { MAILED_TIERS } from "./orders.mjs";

const TIER_LABEL = { bronze: "Bronze — The Playbook", silver: "Silver — Playbook + Platform", gold: "Gold — Premium On-Site Implementation" };

export function siteUrl() {
  return process.env.SITE_URL || "https://plainsightpracticeadvisory.com";
}

async function gotrue(path, opts = {}) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const r = await fetch(process.env.SUPABASE_URL + "/auth/v1/" + path, { ...opts, headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json", ...(opts.headers || {}) } });
  const body = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, body };
}

// Returns the create-account URL for this email, or null if no token could be made.
export async function createAccountLink(email) {
  const site = siteUrl();
  const link = await gotrue("admin/generate_link", { method: "POST", body: JSON.stringify({ type: "recovery", email, redirect_to: site + "/create-account.html" }) });
  const b = link.body || {};
  const hashed = b.hashed_token || (b.properties && b.properties.hashed_token);
  if (!link.ok || !hashed) {
    console.error("generate_link failed:", link.status, JSON.stringify(b).slice(0, 300));
    return null;
  }
  return site + "/create-account.html?token_hash=" + encodeURIComponent(hashed) + "&email=" + encodeURIComponent(email);
}

// actionLink null → no account button (Bronze, or a link that could not be made).
// orderId (the Stripe session) → a link back to the mailing address page, for a buyer who closed it.
export async function sendWelcomeEmail(email, tier, actionLink, orderId) {
  const from = process.env.REMINDER_FROM_EMAIL || "welcome@plainsightpracticeadvisory.com";
  const name = process.env.REMINDER_FROM_NAME || "Plain Sight Practice Advisory";
  const label = TIER_LABEL[tier] || tier;
  const site = siteUrl();
  const mailBlock = orderId && MAILED_TIERS.includes(tier) ? `
      <p style="font-size:15px;line-height:1.6;color:#4A5568;">We mail the printed Playbook and Active Documents Supplement to your practice. If you haven't told us where to send them, please <a href="${site}/welcome.html?session_id=${encodeURIComponent(orderId)}" style="color:#8C6D42;font-weight:bold;">enter your mailing address</a>.</p>` : "";
  const accountBlock = actionLink ? `
      <p style="font-size:15px;line-height:1.6;color:#4A5568;">Thank you for becoming a Plain Sight client. Create your account to open your private portal — it takes about a minute.</p>
      <p style="text-align:center;margin:28px 0;">
        <a href="${actionLink}" style="background:#B8935F;color:#0F1E2E;text-decoration:none;font-weight:bold;padding:14px 30px;border-radius:4px;display:inline-block;">Create your account</a>
      </p>
      <p style="font-size:13px;line-height:1.6;color:#8A94A3;">If the button doesn't work, copy this link into your browser:<br>${actionLink}</p>
      <p style="font-size:13px;line-height:1.6;color:#8A94A3;">Right after you create your account, we'll ask a few quick questions about your practice so we can tailor everything to you.</p>`
    : tier === "bronze" ? `
      <p style="font-size:15px;line-height:1.6;color:#4A5568;">Thank you for becoming a Plain Sight client. Your Playbook and Active Documents Supplement will be sent by mail.</p>`
    : `
      <p style="font-size:15px;line-height:1.6;color:#4A5568;">Thank you for becoming a Plain Sight client. To open your private portal, go to <a href="${site}/create-account.html" style="color:#8C6D42;">${site.replace(/^https?:\/\//, "")}/create-account.html</a> and enter this email address — we'll send you a link to create your account.</p>`;
  const html = `
  <div style="font-family:Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;color:#151B23;">
    <div style="background:#0F1E2E;padding:28px 32px;text-align:center;">
      <div style="font-family:Georgia,serif;color:#fff;font-size:22px;letter-spacing:.5px;">Plain Sight <span style="color:#D9BD90;font-family:Helvetica,Arial,sans-serif;font-size:11px;letter-spacing:3px;">PRACTICE ADVISORY</span></div>
    </div>
    <div style="padding:32px;">
      <p style="font-size:13px;letter-spacing:.14em;text-transform:uppercase;color:#8C6D42;font-weight:bold;margin:0 0 6px;">Welcome</p>
      <h1 style="font-family:Georgia,serif;font-weight:normal;font-size:26px;color:#0F1E2E;margin:0 0 10px;">You're enrolled in ${label}.</h1>${accountBlock}${mailBlock}
    </div>
  </div>`;
  const subject = tier === "bronze" ? "Welcome to Plain Sight" : "Welcome to Plain Sight — create your account to get started";
  const r = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": process.env.BREVO_API_KEY, "Content-Type": "application/json", accept: "application/json" },
    body: JSON.stringify({ sender: { email: from, name: name }, to: [{ email: email }], subject, htmlContent: html })
  });
  if (!r.ok) throw new Error("Brevo: " + r.status + " " + (await r.text()));
}
