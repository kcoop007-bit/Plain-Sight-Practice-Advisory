// POST /.netlify/functions/add-login   Body: { order_id, tier }   Admin only.
// Creates the portal login for a paid order that has none, and emails the buyer the link to open it.
// Environment: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, BREVO_API_KEY
import { db } from "../lib/orders.mjs";
import { caller, json, isId } from "../lib/who.mjs";
import { openPortal, ORDER_COLS } from "../lib/provision.mjs";

export default async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    const me = await caller(req);
    if (!me) return json({ error: "Please sign in." }, 401);
    if (me.role !== "admin") return json({ error: "Admins only." }, 403);
    let b; try { b = await req.json(); } catch { return json({ error: "bad JSON" }, 400); }
    if (!isId(b.order_id)) return json({ error: "Unknown order." }, 400);
    if (!["silver", "gold"].includes(b.tier)) return json({ error: "Choose a package." }, 400);
    const r = await openPortal((await db("memberships?select=" + ORDER_COLS + "&id=eq." + b.order_id))[0], b.tier);
    return r.error ? json({ error: r.error }, r.code) : json({ ok: true, ...r });
  } catch (e) {
    console.error("add-login:", String((e && e.message) || e));
    return json({ error: "Something went wrong. Press the button again." }, 500);
  }
};
