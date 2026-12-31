// One place that records a purchase, used by the Stripe webhook and the mailing address page.
// Whichever runs first creates the row; the other only fills in what is missing. That way neither
// can undo a box Kevin has ticked by hand.

// Which packages are mailed the printed books. The pricing page sells Silver as "Everything in Bronze"
// and Gold as "Everything in Silver", so all three are. To stop mailing one, take it out of this list.
export const MAILED_TIERS = ["bronze", "silver", "gold"];

export const isPaid = (s) => s.payment_status === "paid" || s.payment_status === "no_payment_required";

export async function db(path, opts = {}) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const r = await fetch(process.env.SUPABASE_URL + "/rest/v1/" + path, { ...opts, headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json", ...(opts.headers || {}) } });
  if (!r.ok) throw new Error("Supabase " + path.split("?")[0] + ": " + r.status + " " + (await r.text()).slice(0, 200));
  const t = await r.text(); return t ? JSON.parse(t) : null;
}

export async function recordOrder(s, tier, userId) {
  const email = (s.customer_details && s.customer_details.email) || s.customer_email || null;
  const id = encodeURIComponent(s.id), quiet = { Prefer: "return=minimal" };
  await db("memberships?on_conflict=stripe_session_id", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
    body: JSON.stringify([{ stripe_session_id: s.id, email, tier, needs_books: MAILED_TIERS.includes(tier), stripe_customer: s.customer || null,
      amount_total: s.amount_total || null, paid_at: isPaid(s) ? new Date().toISOString() : null }]) });
  if (userId) await db("memberships?stripe_session_id=eq." + id + "&user_id=is.null", { method: "PATCH", headers: quiet, body: JSON.stringify({ user_id: userId }) });
}
