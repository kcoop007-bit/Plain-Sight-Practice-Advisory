// Packages. Only an administrator can change one. A practice can see its own and ask to talk about it.
//   Practice:       GET                          its package, any change already planned, and its open request
//                   POST { action:"ask", want: silver|gold|stop|talk, note }   dated, and emailed to Plain Sight
//   Administrators: GET ?practice_id=            package, monthly charge, fees, open requests
//                   POST { action, to, practice_id | order_id }  send, down, undo, stop, move, cancel_sessions, approve { id },
//                                                 request_done { id }, reminder_done { kind, id }
// Environment: STRIPE_SECRET_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, BREVO_API_KEY, ORDER_ALERT_TO
//              GOOGLE_SA_KEY, GCAL_ID (to take cancelled sessions off the calendar)
import P from "../../js/packages.js";
import { db } from "../lib/orders.mjs";
import { caller, json, isId } from "../lib/who.mjs";
import { PK, rank, billing, standard, isLive, feePaid, stripe, monthlyPrice, save, setTier, lateSessions, sync, applyDue } from "../lib/billing.mjs";
import { whyNot, ORDER_COLS } from "../lib/provision.mjs";
import { payPage, goingDown, movedDown, staying, askedUs, askedThem, tellUs, tellThem } from "../lib/package-email.mjs";
import { googleToken } from "./book-sessions.mjs";

const COLS = "id,email,role,practice_name,membership_tier,is_active", TIERS = ["bronze", "silver", "gold"];
const profile = async (id) => (await db("profiles?select=" + COLS + "&id=eq." + id))[0];

const isDown = (tier, want) => want === "stop" || (TIERS.includes(want) && rank(want) < rank(tier));
// The end of the paid month someone asked in. Counted back a month at a time if it wasn't known when they asked.
function endOf(r, until) {
  if (r.paid_until) return r.paid_until;
  let d = new Date(until); for (let i = 0; i < 24; i++) { const b = new Date(d); b.setUTCMonth(b.getUTCMonth() - 1); if (b.getTime() <= Date.parse(r.created_at)) break; d = b; }
  return d.toISOString();
}
const openRequests = (id) => db("membership_requests?select=id,want,note,asked_by,paid_until,created_at,approved_at,refund_from&handled_at=is.null&order=created_at.asc&practice_id=eq." + id);

async function view(p) {
  const b = await billing(p.id); if (b && b.moved) p.membership_tier = b.moved;
  const tier = p.membership_tier, live = !!b && isLive(b.status), paid = await feePaid("user_id=eq." + p.id), fees = {};
  TIERS.filter((t) => rank(t) > rank(tier)).forEach((t) => { fees[t] = Math.max(0, PK[t].fee - paid); });
  const next = b && b.next_tier ? { tier: b.next_tier, on: b.change_at } : null, until = live ? b.paid_until : null;
  return { tier, next, fees, live, standard: standard(tier, b), monthly: live ? b.monthly_cents : 0, paid_until: until, late_payment: live && b.status !== "active" && b.status !== "trialing", ended: !!b && b.status === "canceled",
    late: (tier === "gold" && !next) || (next && next.tier === "gold") ? [] : await lateSessions(p.id, next ? next.on : null),
    // A request to stop counts from the day it was made, so a charge that went through afterwards is flagged.
    requests: (await openRequests(p.id)).map((r) => ({ id: r.id, want: r.want, note: r.note, by: r.asked_by, on: r.created_at, approved: !!r.approved_at,
      ends: until && isDown(tier, r.want) ? endOf(r, until) : null, charged_after: r.refund_from || (until && isDown(tier, r.want) && Date.parse(endOf(r, until)) < Date.parse(until) ? endOf(r, until) : null) })) };
}

// What a practice may see: its package, a planned move, its request, and how long its access is paid for. Never a price or a charge.
async function mine(me) {
  const l = (await db("practice_owners?select=practice_id&owner_id=eq." + me.id))[0], p = await profile(l ? l.practice_id : me.id);
  if (!p || !TIERS.includes(p.membership_tier)) return null;   // read again below, once any planned move whose day has come is made
  await applyDue(p.id); p.membership_tier = (await profile(p.id)).membership_tier;
  const b = (await db("practice_billing?select=next_tier,change_at,status,paid_until&practice_id=eq." + p.id))[0], r = await openRequests(p.id);
  return { p, seen: { tier: p.membership_tier, next: b && b.next_tier && b.next_tier !== p.membership_tier ? { tier: b.next_tier, on: b.change_at } : null, paid_until: b && isLive(b.status) ? b.paid_until : null,
    requests: r.filter((x) => !x.approved_at).map((x) => ({ want: x.want, on: x.created_at, until: isDown(p.membership_tier, x.want) ? x.paid_until : null })) } };
}

async function ask(me, m, b) {
  const p = m.p, want = b.want, note = String(b.note || "").trim().slice(0, 1000) || null;
  if (!["silver", "gold", "stop", "talk"].includes(want) || want === p.membership_tier || (want === "stop" && p.membership_tier === "bronze")) return json({ error: "Choose what you'd like to talk about." }, 400);
  if (want === "talk" && !note) return json({ error: "Tell us what you'd like to talk about." }, 400);
  const again = m.seen.requests.find((x) => x.want === want); if (again && want !== "talk") return json({ ok: true, on: again.on });   // the first date stands
  if (m.seen.requests.length >= 5) return json({ error: "We already have your requests, and we'll be in touch." }, 409);
  let bill = null; try { bill = await billing(p.id); } catch (e) { console.error("package ask:", String((e && e.message) || e)); }   // the request is kept even if Stripe can't be reached
  const live = !!bill && isLive(bill.status);
  const r = (await db("membership_requests", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify([{ practice_id: p.id, asked_by: me.email, want, note, paid_until: live ? bill.paid_until : null }]) }))[0];
  const will = live && !(bill.next_tier === "bronze" || bill.next_tier === p.membership_tier) ? { cents: bill.monthly_cents, on: bill.paid_until } : null;
  await tellUs(...askedUs(p, me.email, want, note, r.created_at, will), "/account.html?user=" + p.id);
  await tellThem(me.email, askedThem(p.membership_tier, want, r.created_at, isDown(p.membership_tier, want) ? { until: r.paid_until } : null));
  return json({ ok: true, on: r.created_at });
}

async function goDown(p, b, to, email) {
  const f = { cancel_at_period_end: to === "bronze" }, usual = standard(p.membership_tier, b);   // an amount set by hand is left as it is
  // Put the price back first if an earlier choice had already changed it, then set the one for this move.
  const sub = await stripe("subscriptions/" + b.subscription_id), it = sub.items.data[0], want = to === "bronze" ? p.membership_tier : to;
  if (usual && !P.isMonthly(want, it.price.unit_amount)) { f.items = { 0: { id: it.id, price: await monthlyPrice(want) } }; f.proration_behavior = "none"; }
  const now = await stripe("subscriptions/" + sub.id, f), row = await sync(p.id, now, { ...b, next_tier: null, change_at: null });
  await save(p.id, { next_tier: to, change_at: row.paid_until });
  const late = to !== "gold" && p.membership_tier === "gold" ? (await lateSessions(p.id, row.paid_until)).length : 0;
  await tellThem(email, goingDown(p.membership_tier, to, row.paid_until, late, usual, P.isMonthly(p.membership_tier, b.monthly_cents) ? b.monthly_cents : undefined));
}

// Approving a request to move down or stop. It takes effect at the end of the paid month they asked in. If that date has
// already passed, it takes effect now, and a charge made since then is flagged until it has been refunded.
async function approve(p, bill, r, email) {
  const to = r.want === "stop" ? "bronze" : r.want, from = p.membership_tier, live = !!bill && isLive(bill.status), end = live ? endOf(r, bill.paid_until) : null;
  const done = (v) => db("membership_requests?id=eq." + r.id, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ approved_at: new Date().toISOString(), ...v }) });
  if (live && Date.parse(end) >= Date.parse(bill.paid_until)) {
    await goDown(p, bill, to, email); await done({ handled_at: new Date().toISOString() }); return { on: bill.paid_until };
  }
  const late = from === "gold" ? (await lateSessions(p.id)).length : 0;
  if (live) {
    const plan = { ...bill, next_tier: to, change_at: new Date().toISOString() }; await save(p.id, { next_tier: to, change_at: plan.change_at });
    if (to === "bronze") await sync(p.id, await stripe("subscriptions/" + bill.subscription_id, null, "DELETE"), plan);
    else {
      const sub = await stripe("subscriptions/" + bill.subscription_id), it = sub.items.data[0];
      await sync(p.id, standard(from, { ...bill, next_tier: null }) ? await stripe("subscriptions/" + sub.id, { items: { 0: { id: it.id, price: await monthlyPrice(to) } }, proration_behavior: "none", cancel_at_period_end: false }) : sub, plan);
    }
  } else await setTier(p.id, to);
  await done(live ? { refund_from: end } : { handled_at: new Date().toISOString() });
  await tellThem(email, movedDown(from, to, end, late)); return { on: null, refund_from: live ? end : null };
}

export default async (req) => {
  try {
    const me = await caller(req);
    if (!me || me.is_active === false) return json({ error: "Please sign in." }, 401);
    const admin = me.role === "admin", post = req.method === "POST"; let b = {};
    if (post) { try { b = await req.json(); } catch { return json({ error: "bad JSON" }, 400); } }
    else if (req.method !== "GET") return json({ error: "GET or POST only" }, 405);
    if (!admin) {
      const m = await mine(me); if (!m) return json({ error: "This account has no package." }, 404);
      if (!post) return json(m.seen);
      return b.action === "ask" ? await ask(me, m, b) : json({ error: "Contact us and we'll help you change your package." }, 403);
    }

    const act = b.action, to = b.to;
    if (act === "request_done") { if (!isId(b.id)) return json({ error: "Unknown request." }, 400); await db("membership_requests?id=eq." + b.id, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ handled_at: new Date().toISOString() }) }); return json({ ok: true }); }
    if (act === "reminder_done") {
      if (!["call_buyer", "offer_silver"].includes(b.kind) || !isId(b.id)) return json({ error: "Unknown reminder." }, 400);
      await db("account_reminders?on_conflict=kind,subject_id", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" }, body: JSON.stringify([{ kind: b.kind, subject_id: b.id }]) }); return json({ ok: true });
    }
    if (post && b.order_id && act === "send") return await sendForOrder(b);
    const pid = post ? b.practice_id : new URL(req.url).searchParams.get("practice_id");
    if (!isId(pid)) return json({ error: "Unknown account." }, 400);
    const p = await profile(pid);
    if (!p || p.role === "admin" || !TIERS.includes(p.membership_tier)) return json({ error: "This account has no package." }, 404);
    if ((await db("practice_owners?select=practice_id&owner_id=eq." + pid)).length) return json({ error: "This is an owner login. Open the practice's account." }, 400);
    const v = await view(p);
    if (!post) return json(v);

    const bill = (await db("practice_billing?practice_id=eq." + pid))[0], cur = p.membership_tier, own = await db("practice_owners?select=owner_id&practice_id=eq." + pid);
    const contact = own.length ? await profile(own[0].owner_id) : p;   // emails go to the person who decides: the owner if there is one

    if (act === "send") {
      if (!["silver", "gold"].includes(to) || rank(to) < rank(cur) || (to === cur && v.live)) return json({ error: "There is nothing to pay for that." }, 400);
      return await offer({ practice_id: pid }, to, contact.email, to === cur);
    }
    if (act === "down") {
      if (!TIERS.includes(to) || rank(to) >= rank(cur)) return json({ error: "Choose a package below the one you have." }, 400);
      if (!standard(cur, bill)) return json({ error: "There is no standard monthly charge to change. Use “Change it now” instead." }, 409);
      await goDown(p, bill, to, contact.email); return json({ ok: true });
    }
    if (act === "approve") {
      const r = isId(b.id) && (await openRequests(pid)).find((x) => x.id === b.id);
      if (!r || r.approved_at || !isDown(cur, r.want)) return json({ error: "There is no request to approve." }, 409);
      if (bill && bill.next_tier) return json({ error: "A change is already planned. Undo it first." }, 409);
      return json({ ok: true, ...(await approve(p, bill, r, contact.email)) });
    }
    if (act === "undo") {
      if (!bill || !bill.next_tier || !isLive(bill.status)) return json({ error: "There is no change to undo." }, 409);
      const sub = await stripe("subscriptions/" + bill.subscription_id), it = sub.items.data[0], f = { cancel_at_period_end: false };
      if (bill.next_tier !== cur && !P.isMonthly(cur, it.price.unit_amount) && P.isMonthly(bill.next_tier, it.price.unit_amount)) { f.items = { 0: { id: it.id, price: await monthlyPrice(cur) } }; f.proration_behavior = "none"; }
      const kept = await sync(pid, await stripe("subscriptions/" + sub.id, f), { ...bill, next_tier: null, change_at: null });
      await save(pid, { next_tier: null, change_at: null });
      if (bill.next_tier !== cur) await tellThem(contact.email, staying(cur, kept.monthly_cents));
      return json({ ok: true });
    }
    if (act === "stop") {           // the package stays and the monthly charge ends with the paid month
      if (!v.live) return json({ error: "There is no monthly charge to stop." }, 409);
      if (v.next) return json({ error: "A change is already planned. Undo it first." }, 409);
      const row = await sync(pid, await stripe("subscriptions/" + bill.subscription_id, { cancel_at_period_end: true }), bill);
      await save(pid, { next_tier: cur, change_at: row.paid_until }); return json({ ok: true });
    }
    if (act === "move") {           // now, without a payment page
      if (!TIERS.includes(to) || to === cur) return json({ error: "Choose a different package." }, 400);
      if (v.next) return json({ error: "A change is already planned. Undo it first." }, 409);
      if (to === "bronze" && v.live) return json({ error: "They still have a monthly charge. Use “When the paid month ends” so it stops." }, 409);
      await setTier(pid, to); return json({ ok: true });
    }
    if (act === "cancel_sessions") {
      const list = v.late; if (!list.length) return json({ error: "There are no sessions to cancel." }, 409);
      const token = await googleToken(JSON.parse(process.env.GOOGLE_SA_KEY)), cal = encodeURIComponent(process.env.GCAL_ID); let done = 0;
      for (const s of list) {
        if (s.gcal_event_id) { const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${cal}/events/${encodeURIComponent(s.gcal_event_id)}`, { method: "DELETE", headers: { Authorization: "Bearer " + token } }); if (!r.ok && r.status !== 404 && r.status !== 410) continue; }
        await db("client_sessions?id=eq." + s.id, { method: "DELETE", headers: { Prefer: "return=minimal" } }); done++;
      }
      return done === list.length ? json({ ok: true, cancelled: done }) : json({ error: `${done} of ${list.length} sessions were cancelled. Press the button again for the rest.` }, 502);
    }
    return json({ error: "Unknown action." }, 400);
  } catch (e) {
    console.error("package:", String((e && e.message) || e));
    return json({ error: "Something went wrong, and we couldn't finish. Please try again." }, 500);
  }
};

async function offer(who, to, email, same) {
  const o = (await db("package_offers", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify([{ ...who, tier: to }]) }))[0];
  return (await tellThem(email, payPage(to, o.id, same))) ? json({ ok: true, email }) : json({ error: "The email couldn't be sent. Press the button again." }, 502);
}
async function sendForOrder(b) {
  if (!isId(b.order_id)) return json({ error: "Unknown order." }, 400);
  if (!["silver", "gold"].includes(b.to)) return json({ error: "Choose a package." }, 400);
  const o = (await db("memberships?select=" + ORDER_COLS + "&id=eq." + b.order_id))[0], no = await whyNot(o);
  return no ? json({ error: no.error }, no.code) : offer({ order_id: o.id }, b.to, o.email);
}
