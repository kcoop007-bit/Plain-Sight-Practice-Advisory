// Packages and monthly charges. Stripe is the record of what is charged; practice_billing is our copy of it,
// plus the one thing Stripe doesn't know: which package the practice moves to when the paid month ends.
import P from "../../js/packages.js";
import { db } from "./orders.mjs";

export const PK = P.PACKAGES, rank = P.rank;
const quiet = { Prefer: "return=minimal" };
const site = () => process.env.SITE_URL || "https://plainsightpracticeadvisory.com";

export async function stripe(path, form, method) {
  const f = new URLSearchParams();
  (function put(o, pre) { for (const [k, v] of Object.entries(o || {})) { const key = pre ? `${pre}[${k}]` : k; if (v && typeof v === "object") put(v, key); else if (v !== undefined && v !== null) f.append(key, String(v)); } })(form, "");
  const r = await fetch("https://api.stripe.com/v1/" + path, { method: method || (form ? "POST" : "GET"), headers: { Authorization: "Bearer " + process.env.STRIPE_SECRET_KEY, ...(form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) }, body: form ? f.toString() : undefined });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error("Stripe " + path.split("?")[0] + ": " + r.status + " " + ((b.error && b.error.message) || "")); e.status = r.status; throw e; }
  return b;
}
const LIVE = ["active", "trialing", "past_due", "unpaid"];
export const isLive = (st) => LIVE.includes(st);
const item = (sub) => ((sub.items && sub.items.data) || []).find((x) => x.price && x.price.recurring) || (sub.items && sub.items.data[0]) || {};
const iso = (s) => (s ? new Date(s * 1000).toISOString() : null);
const facts = (sub) => { const it = item(sub); return { customer_id: typeof sub.customer === "string" ? sub.customer : (sub.customer || {}).id, subscription_id: sub.id, status: sub.status, monthly_cents: it.price ? it.price.unit_amount * (it.quantity || 1) : null, paid_until: iso(it.current_period_end || sub.current_period_end) }; };

// The monthly price is one that already exists in Stripe, found by its amount, so test and live both work.
export async function monthlyPrice(tier) {
  const all = (await stripe("prices?active=true&type=recurring&limit=100")).data;
  const p = all.find((x) => x.unit_amount === PK[tier].monthly && x.currency === "usd" && x.recurring.interval === "month" && x.recurring.interval_count === 1);
  if (!p) throw new Error("no monthly price for " + tier);
  return p.id;
}

export async function save(practiceId, v) {
  const r = await db("practice_billing?on_conflict=practice_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=representation" }, body: JSON.stringify([{ practice_id: practiceId, ...v, updated_at: new Date().toISOString() }]) });
  return r[0];
}
// A package belongs to the practice, so the owner's login always moves with it.
export async function setTier(practiceId, tier) {
  const own = await db("practice_owners?select=owner_id&practice_id=eq." + practiceId);
  await db("profiles?role=neq.admin&id=in.(" + [practiceId, ...own.map((o) => o.owner_id)].join(",") + ")", { method: "PATCH", headers: quiet, body: JSON.stringify({ membership_tier: tier }) });
}

// Bring our copy up to date with a subscription, and make a planned move once its date has come.
export async function sync(practiceId, sub, row) {
  row = row || (await db("practice_billing?practice_id=eq." + practiceId))[0] || {};
  const v = facts(sub), due = row.next_tier && (!isLive(sub.status) || Date.parse(row.change_at) <= Date.now());
  if (due) { await setTier(practiceId, row.next_tier); v.next_tier = null; v.change_at = null; if (!isLive(sub.status)) v.status = "ended"; }
  return { ...(await save(practiceId, v)), moved: due ? row.next_tier : null };
}

// Planned moves whose day has come, for one practice or for all. Stripe also tells us, but this doesn't depend on it.
export async function applyDue(practiceId) {
  const rows = await db("practice_billing?select=practice_id&next_tier=not.is.null&change_at=lte." + encodeURIComponent(new Date().toISOString()) + (practiceId ? "&practice_id=eq." + practiceId : ""));
  for (const r of rows) try { await billing(r.practice_id); } catch (e) { console.error("planned move:", r.practice_id, String((e && e.message) || e)); }
  return rows.length;
}

// Our copy, refreshed from Stripe. A practice that paid before this existed is found through its order.
export async function billing(practiceId) {
  let row = (await db("practice_billing?practice_id=eq." + practiceId))[0];
  if (row && row.subscription_id) {
    if (row.status !== "ended") try { row = await sync(practiceId, await stripe("subscriptions/" + row.subscription_id), row); } catch (e) { if (e.status !== 404) throw e; }
    if (isLive(row.status) || row.moved) return row;
  }
  const orders = await db("memberships?select=stripe_customer&stripe_customer=not.is.null&order=created_at.desc&user_id=eq." + practiceId);
  for (const c of new Set(orders.map((o) => o.stripe_customer))) {
    let subs; try { subs = (await stripe("subscriptions?status=all&limit=20&customer=" + encodeURIComponent(c))).data; } catch (e) { if (e.status === 404 || e.status === 400) continue; throw e; }
    const live = subs.find((s) => isLive(s.status));
    if (live) return sync(practiceId, live, {});
  }
  return row || null;
}

// True when what the practice pays each month is exactly what its package costs. Anything else is handled by hand:
// the practice sees its package and how to reach us, and no prices.
export function standard(tier, b) {
  const live = !!b && isLive(b.status);
  if (tier === "bronze") return !live;
  if (!live || b.next_tier === tier) return false;
  return P.isMonthly(b.next_tier && b.next_tier !== "bronze" ? b.next_tier : tier, b.monthly_cents);
}

// What has been paid in one-time fees counts toward the next package.
export async function feePaid(where) {
  const rows = await db("memberships?select=tier,amount_total&paid_at=not.is.null&" + where);
  return rows.reduce((m, o) => Math.max(m, PK[o.tier] ? P.feeIn(o.tier, o.amount_total) : 0), 0);
}

// A payment page for moving up, or for starting the monthly charge on the package someone already has.
export async function checkout({ practice, order, to, offer }) {
  const same = practice && practice.membership_tier === to;
  const fee = same ? 0 : Math.max(0, PK[to].fee - (await feePaid(practice ? "user_id=eq." + practice.id : "id=eq." + order.id)));
  const b = practice ? await billing(practice.id) : null;
  const name = PK[to].label, lines = [{ price: await monthlyPrice(to), quantity: 1 }];
  if (fee) lines.push({ quantity: 1, price_data: { currency: "usd", unit_amount: fee, product_data: { name: name + " onboarding" } } });
  const meta = { kind: "package", to, practice_id: practice ? practice.id : null, order_id: order ? order.id : null, offer_id: offer || null, replaces: b && isLive(b.status) ? b.subscription_id : null };
  const s = await stripe("checkout/sessions", { mode: "subscription", line_items: Object.assign({}, lines), metadata: meta, subscription_data: { metadata: meta },
    ...(PK[to].extraNote ? { custom_text: { submit: { message: PK[to].extraNote } } } : {}),
    ...(b && b.customer_id ? { customer: b.customer_id } : { customer_email: (practice || order).email }),
    success_url: site() + "/package.html?paid=1", cancel_url: site() + "/package.html" });
  return { url: s.url, fee };
}

// Booked sessions that fall after the practice stops being Gold.
export const lateSessions = (practiceId, from) => db("client_sessions?select=id,title,starts_at,gcal_event_id&order=starts_at.asc&user_id=eq." + practiceId + "&starts_at=gt." + encodeURIComponent(from || new Date().toISOString()));
