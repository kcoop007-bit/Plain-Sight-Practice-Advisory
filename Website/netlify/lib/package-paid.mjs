// What happens when Stripe says a package payment went through, or a monthly charge changed.
import P from "../../js/packages.js";
import { db, isPaid } from "./orders.mjs";
import { PK, stripe, billing, sync, save, setTier, isLive } from "./billing.mjs";
import { openPortal, ORDER_COLS } from "./provision.mjs";
import { movedUp, tellThem, tellUs } from "./package-email.mjs";
const quiet = { Prefer: "return=minimal" };

export async function packagePaid(s) {
  if (!isPaid(s)) return "not paid yet";
  const m = s.metadata, to = m.to; let pid = m.practice_id || null;
  if ((await db("memberships?select=id&stripe_session_id=eq." + encodeURIComponent(s.id))).length) return "already done";
  const sub = await stripe("subscriptions/" + s.subscription), order = m.order_id ? (await db("memberships?select=" + ORDER_COLS + "&id=eq." + m.order_id))[0] : null;
  if (!pid && order && order.user_id) pid = order.user_id;                    // they were given a login in between
  const old = pid ? await billing(pid) : null, p = pid ? (await db("profiles?select=id,email,practice_name,membership_tier&id=eq." + pid))[0] : null;
  const email = (p && p.email) || (order && order.email) || (s.customer_details || {}).email;

  // Paid twice: stop the second monthly charge at once and leave the refund to a person.
  if (p && p.membership_tier === to && old && isLive(old.status) && old.subscription_id !== sub.id && P.isMonthly(to, old.monthly_cents)) {
    if (isLive(sub.status)) await stripe("subscriptions/" + sub.id, null, "DELETE");
    await tellUs(`${email} may have paid twice`, [`They were already on ${PK[to].label} when a second payment came in. I stopped the second monthly charge. Check Stripe and refund the second payment if it was a mistake.`], "/account.html?user=" + pid);
    return "duplicate";
  }
  if (!pid) {
    const r = await openPortal(order, to);
    if (r.error) { await tellUs(`${email} paid for ${PK[to].label}, and the portal couldn't be opened`, [r.error, "Their payment went through, so this needs you."], "/admin.html"); throw new Error("openPortal: " + r.error); }
    pid = r.user_id;
  }
  const was = p ? p.membership_tier : "bronze";
  await save(pid, { next_tier: null, change_at: null }); await sync(pid, sub, {});
  await setTier(pid, to);
  // Stop the old charge. Its unused days become a credit that Stripe takes off the next bill.
  if (m.replaces && m.replaces !== sub.id && isLive((await stripe("subscriptions/" + m.replaces)).status)) await stripe("subscriptions/" + m.replaces, { prorate: true, invoice_now: true }, "DELETE");
  if (m.offer_id) await db("package_offers?id=eq." + m.offer_id, { method: "PATCH", headers: quiet, body: JSON.stringify({ used_at: new Date().toISOString() }) });
  // Written last: this row is what says the payment has been handled. The books went out with the first order.
  await db("memberships?on_conflict=stripe_session_id", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" }, body: JSON.stringify([{ user_id: pid, tier: to, stripe_session_id: s.id, stripe_customer: s.customer || null, amount_total: s.amount_total || null, email, needs_books: false, paid_at: new Date().toISOString() }]) });
  if (p) { const own = (await db("practice_owners?select=owner_id&practice_id=eq." + pid))[0]; const who = own ? (await db("profiles?select=email&id=eq." + own.owner_id))[0].email : p.email; if (was !== to) await tellThem(who, movedUp(to)); }
  await tellUs(was === to ? `${email} started monthly payments` : `${(p && p.practice_name) || email} moved from ${PK[was].label} to ${PK[to].label}`, ["The payment went through and their access is open."], "/account.html?user=" + pid);
  return "done";
}

// customer.subscription.updated and .deleted. The subscription is read again, so a late or repeated notice can't undo anything.
export async function chargeChanged(id) {
  const row = (await db("practice_billing?subscription_id=eq." + encodeURIComponent(id)))[0]; if (!row) return "not ours";
  const r = await sync(row.practice_id, await stripe("subscriptions/" + encodeURIComponent(id)), row);
  const path = "/account.html?user=" + row.practice_id, bad = (x) => x === "past_due" || x === "unpaid";
  if (r.moved || (bad(r.status) && !bad(row.status)) || (r.status === "canceled" && row.status !== "canceled")) {
    const p = (await db("profiles?select=email,practice_name&id=eq." + row.practice_id))[0], who = p.practice_name || p.email;
    if (r.moved) await tellUs(`${who}: the planned change has happened`, [isLive(r.status) ? `They are on ${PK[r.moved].label} now.` : `Their monthly charge has ended. They are on ${PK[r.moved].label}.`], path);
    else if (bad(r.status)) await tellUs(`Monthly payment failed: ${who}`, ["Stripe will try the card again. Their access hasn't changed."], path);
    else await tellUs(`Monthly charge ended: ${who}`, ["Nobody planned this on the package page. Their access hasn't changed, so decide what they should have."], path);
  }
  return "synced";
}
