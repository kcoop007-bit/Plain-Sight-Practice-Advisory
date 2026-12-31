// The mailing address page (welcome.html) after a payment. There is no login: Bronze buyers never have one.
//   GET  ?session_id=cs_...            → { mailed, paid, has_address, shipped }
//   POST { session_id, name, practice, line1, line2, city, state, zip }
//
// The Stripe session id is the key to one order and only that order. It is long, random, and only the buyer's own
// browser and email have it. A saved address is never sent back, so even a leaked link shows nobody's address.
//
// Environment: STRIPE_SECRET_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, BREVO_API_KEY,
//              ORDER_ALERT_TO (where "ready to ship" emails go; HOMEWORK_ALERT_TO is used if it is not set)
import { tierFromSession } from "./verify-session.mjs";
import { db, recordOrder, isPaid, MAILED_TIERS } from "../lib/orders.mjs";
import { readyToShip } from "../lib/order-email.mjs";
import { send } from "../lib/homework-email.mjs";

const json = (o, code = 200) => new Response(JSON.stringify(o), { status: code, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const STATES = "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA PR RI SC SD TN TX UT VT VA WA WV WI WY".split(" ");

export function clean(b) {
  const f = (k, n) => String(b[k] == null ? "" : b[k]).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
  const a = { ship_name: f("name", 100), ship_practice: f("practice", 120) || null, ship_line1: f("line1", 120), ship_line2: f("line2", 120) || null,
    ship_city: f("city", 80), ship_state: f("state", 2).toUpperCase(), ship_zip: f("zip", 10) };
  if (a.ship_name.length < 2) return { error: "Enter the name of the person the package should go to." };
  if (a.ship_line1.length < 4) return { error: "Enter the street address." };
  if (a.ship_city.length < 2) return { error: "Enter the city." };
  if (!STATES.includes(a.ship_state)) return { error: "Choose the state." };
  if (!/^\d{5}(-\d{4})?$/.test(a.ship_zip)) return { error: "Enter a five-digit ZIP code." };
  return { a };
}

async function paidSession(sid) {
  if (!/^cs_(test_|live_)?[A-Za-z0-9]{10,}$/.test(sid || "")) return null;
  const r = await fetch("https://api.stripe.com/v1/checkout/sessions/" + sid + "?expand[]=line_items.data.price", { headers: { Authorization: "Bearer " + process.env.STRIPE_SECRET_KEY } });
  if (r.status === 404 || r.status === 400) return null;
  if (!r.ok) throw new Error("Stripe: " + r.status);
  return r.json();
}

export default async (req) => {
  try {
    const post = req.method === "POST"; let b = {};
    if (post) { try { b = await req.json(); } catch { return json({ error: "bad JSON" }, 400); } }
    else if (req.method !== "GET") return json({ error: "GET or POST only" }, 405);
    const s = await paidSession(post ? String(b.session_id || "") : new URL(req.url).searchParams.get("session_id"));
    const tier = s && tierFromSession(s);
    if (!s || !tier) return json({ error: "We couldn't find this order." }, 404);
    const q = "memberships?stripe_session_id=eq." + encodeURIComponent(s.id);

    if (!post) {
      const o = (await db(q + "&select=address_at,shipped_at"))[0] || {};
      return json({ mailed: MAILED_TIERS.includes(tier), paid: isPaid(s), has_address: !!o.address_at, shipped: !!o.shipped_at });
    }
    if (!MAILED_TIERS.includes(tier)) return json({ error: "This order isn't mailed." }, 400);
    if (!isPaid(s)) return json({ error: "Your payment is still going through. Please try again in a few minutes." }, 409);
    const c = clean(b); if (c.error) return json(c, 400);

    await recordOrder(s, tier);
    const before = (await db(q + "&select=address_at,shipped_at,email,tier,ship_name,ship_practice,ship_line1,ship_line2,ship_city,ship_state,ship_zip"))[0];
    // "Not shipped yet" is checked by the database as it saves, so an address can't change under a package already sent.
    const saved = await db(q + "&shipped_at=is.null", { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ ...c.a, needs_books: true, address_at: new Date().toISOString() }) });
    if (!saved || !saved.length) return json({ error: "Your books have already shipped. Contact us and we'll help." }, 409);

    const changed = !before.address_at || Object.keys(c.a).some((k) => (before[k] || null) !== (c.a[k] || null));
    if (changed) {
      try {
        const to = process.env.ORDER_ALERT_TO || process.env.HOMEWORK_ALERT_TO;
        if (!to) throw new Error("no ORDER_ALERT_TO set");
        await send(to, readyToShip(saved[0], !!before.address_at));
      } catch (e) { console.error("mailing-address alert:", String((e && e.message) || e)); }   // the Accounts page still shows it
    }
    return json({ ok: true });
  } catch (e) {
    console.error("mailing-address:", String((e && e.message) || e));
    return json({ error: "Something went wrong saving that. Please try again." }, 500);
  }
};
