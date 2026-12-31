import { wrap, esc } from "./homework-email.mjs";
const site = () => process.env.SITE_URL || "https://plainsightpracticeadvisory.com";
const TIER = { bronze: "Bronze", silver: "Silver", gold: "Gold" };
export function readyToShip(o, changed) {
  const lines = [o.ship_name, o.ship_practice, o.ship_line1, o.ship_line2, `${o.ship_city}, ${o.ship_state} ${o.ship_zip}`].filter(Boolean).map(esc).join("<br>");
  const who = o.ship_practice || o.ship_name;
  return { subject: changed ? `New mailing address: ${who}` : `Playbook to ship: ${who} (${TIER[o.tier] || ""}, paid)`, htmlContent: wrap([
    changed ? "The buyer changed the mailing address. The books haven't been marked as shipped." : `Payment is confirmed and the mailing address is in.`,
    `<strong>${lines}</strong>`, `${TIER[o.tier] || ""} order, ${esc(o.email || "no email on file")}`],
    "Open the order", site() + "/account.html?order=" + encodeURIComponent(o.id)) };
}
