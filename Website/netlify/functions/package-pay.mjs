// GET /.netlify/functions/package-pay?offer=<id>   The "Review and pay" button in our email.
// Opens a fresh Stripe payment page each time, because Stripe's own pages stop working after a day.
import { db } from "../lib/orders.mjs";
import { isId } from "../lib/who.mjs";
import { checkout, rank, billing, isLive } from "../lib/billing.mjs";
import { whyNot, ORDER_COLS } from "../lib/provision.mjs";

const go = (url) => new Response(null, { status: 303, headers: { Location: url, "Cache-Control": "no-store" } });
export default async (req) => {
  const site = process.env.SITE_URL || "https://plainsightpracticeadvisory.com", closed = go(site + "/package.html?link=closed");
  try {
    const id = new URL(req.url).searchParams.get("offer"); if (!isId(id)) return closed;
    const o = (await db("package_offers?id=eq." + id))[0];
    if (!o || o.used_at || Date.parse(o.expires_at) < Date.now()) return closed;
    if (o.order_id) {
      const order = (await db("memberships?select=" + ORDER_COLS + "&id=eq." + o.order_id))[0];
      return (await whyNot(order)) ? closed : go((await checkout({ order, to: o.tier, offer: id })).url);
    }
    const practice = (await db("profiles?select=id,email,membership_tier,is_active&id=eq." + o.practice_id))[0], b = await billing(o.practice_id);
    if (!practice || practice.is_active === false || rank(o.tier) < rank(practice.membership_tier) || (o.tier === practice.membership_tier && b && isLive(b.status))) return closed;
    return go((await checkout({ practice, to: o.tier, offer: id })).url);
  } catch (e) { console.error("package-pay:", String((e && e.message) || e)); return go(site + "/package.html?link=error"); }
};
