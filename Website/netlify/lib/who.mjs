// Who is asking, read from their own token and never from the request body.
import { db } from "./orders.mjs";
export const json = (o, code = 200) => new Response(JSON.stringify(o), { status: code, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
export async function caller(req) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const r = await fetch(process.env.SUPABASE_URL + "/auth/v1/user", { headers: { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, Authorization: "Bearer " + token } });
  const u = r.ok ? await r.json().catch(() => null) : null;
  if (!u || !u.id) return null;
  return (await db("profiles?select=id,email,role,is_active&id=eq." + u.id))[0] || null;
}
export const isId = (v) => /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(String(v || ""));
