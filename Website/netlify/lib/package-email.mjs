// The short emails about a change of package: to the practice, and to Plain Sight.
import P from "../../js/packages.js";
import { wrap, esc, send } from "./homework-email.mjs";
const site = () => process.env.SITE_URL || "https://plainsightpracticeadvisory.com", K = P.PACKAGES;
export const day = (d) => new Date(d).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "long", day: "numeric", year: "numeric" });
export const payPage = (to, offer, same) => ({ subject: `Your Plain Sight ${K[to].label} program`, htmlContent: wrap([
  same ? `Your ${K[to].label} program continues month to month. Press the button to review and set up the monthly payment.` : `Your ${K[to].label} program is ready to start. Press the button to review and pay. ${to === "gold" ? "Your Gold access opens" : "Your portal opens"} as soon as the payment goes through.`,
  ...(K[to].extraNote ? [K[to].extraNote] : []),
  "The link works for 14 days."], "Review and pay", site() + "/.netlify/functions/package-pay?offer=" + offer) });
export const goingDown = (from, to, when, late, usual = true, pays = K[from].monthly) => ({ subject: `Your package changes on ${day(when)}`, htmlContent: wrap([
  to === "bronze" ? `Your ${K[from].label} membership ends on ${day(when)}, the end of the month you've paid for. Your portal stays open until then, and you won't be charged again. The printed Playbook and documents are yours to keep. We'll keep your saved work in case you come back.`
    : `You keep everything in ${K[from].label} until ${day(when)}, the end of the month you've paid for. That day you move to ${K[to].label}.${usual ? ` Your monthly charge changes from ${P.money(pays)} to ${P.money(K[to].monthly)}.` : ""} Your portal and everything you've saved stay the same.`,
  ...(late ? [`You have ${late} appointment${late === 1 ? "" : "s"} booked after that date. ${late === 1 ? "It" : "They"} won't take place.`] : []),
  "If you change your mind before then, contact us and we'll keep you where you are."], "Contact us", site() + "/index.html#contact") });
// Approved after the paid month they asked in had already ended.
export const movedDown = (from, to, end, late) => ({ subject: to === "bronze" ? `Your ${K[from].label} membership has ended` : `You are a ${K[to].label} member now`, htmlContent: wrap([
  to === "bronze" ? `We've stopped your ${K[from].label} membership, as you asked. The printed Playbook and documents are yours to keep. We'll keep your saved work in case you come back.`
    : `We've moved you from ${K[from].label} to ${K[to].label}, as you asked. Your portal and everything you've saved stay the same.`,
  ...(end ? [`Your request counts from the day you made it. The month you had paid for ended on ${day(end)}, so we'll refund ${to === "bronze" ? "what you were charged after that" : "the difference on what you were charged after that"}.`] : []),
  ...(late ? [`You have ${late} appointment${late === 1 ? "" : "s"} booked that won't take place.`] : [])], "Contact us", site() + "/index.html#contact") });
export const staying = (tier, pays = K[tier].monthly) => ({ subject: `You're staying on ${K[tier].label}`, htmlContent: wrap([`Your package won't change. You're still on ${K[tier].label}, at ${P.money(pays)} a month.`], "Open your portal", site() + "/sessions.html") });
export const movedUp = (to) => ({ subject: `You're on ${K[to].label} now`, htmlContent: wrap([`Thank you. Your payment went through and your ${K[to].label} program is open.`, to === "gold" ? "The next step is to choose the dates for your sessions." : "Everything is ready in your portal."], to === "gold" ? "Choose your dates" : "Open your portal", site() + (to === "gold" ? "/scheduling.html" : "/sessions.html")) });
const about = (tier, want) => (want === "stop" ? `stop your ${K[tier].label} membership` : want === "talk" ? "talk about your membership" : `talk about moving from ${K[tier].label} to ${K[want].label}`);
// `down` is set for a request to stop or move down: { until } is the end of the month they have paid for, if there is one.
const keep = (tier, down) => (down.until ? `You keep your ${K[tier].label} access through ${day(down.until)}, the end of the month you've already paid for.` : `You keep your ${K[tier].label} access through the end of the month you've already paid for.`);
export const askedThem = (tier, want, when, down) => ({ subject: want === "stop" ? "We have your request to stop your membership" : "We have your request about your membership", htmlContent: wrap(want === "stop"
  ? [`You asked us on ${day(when)} to ${about(tier, want)}. That date counts, even if we haven't spoken yet.`, keep(tier, down) + " Your membership ends then. We'll email you to confirm it.", "We may call to see if we can help, but you don't have to talk with us first."]
  : [`You asked us on ${day(when)} to ${about(tier, want)}. ${down ? "That date counts, even if we haven't spoken yet." : "We'll be in touch. Nothing changes until we've talked."}`, ...(down ? [`${keep(tier, down)} You move to ${K[want].label} then. We'll be in touch, and we'll email you to confirm it.`] : [])], "Open your membership page", site() + "/membership.html") });
// The alert to Plain Sight: subject and paragraphs. `charge` is the next monthly charge, if one is coming.
export const askedUs = (p, by, want, note, when, charge) => { const who = p.practice_name || p.email, t = K[p.membership_tier].label; return [
  want === "stop" ? `${who} asked to stop their ${t} membership` : want === "talk" ? `${who} wants to talk about their membership` : `${who} wants to talk about moving from ${t} to ${K[want].label}`,
  [`${by} asked on ${day(when)}.`, ...(note ? [`They wrote: “${note}”`] : []), ...(want === "stop" ? ["Their request counts from that date, whether or not you've spoken.", ...(charge ? [`Their next charge is ${P.money(charge.cents)} on ${day(charge.on)}. Make the change in Accounts before then. If the charge goes through first, it needs refunding.`] : [])] : [])]]; };
// To Plain Sight. Never throws: the Accounts page shows the same thing.
export async function tellUs(subject, paras, path) {
  try { const to = process.env.ORDER_ALERT_TO || process.env.HOMEWORK_ALERT_TO; if (!to) throw new Error("no ORDER_ALERT_TO set"); await send(to, { subject, htmlContent: wrap(paras.map(esc), "Open the account", site() + path) }); }
  catch (e) { console.error("package alert:", String((e && e.message) || e)); }
}
export async function tellThem(to, mail) { try { await send(to, mail); return true; } catch (e) { console.error("package email:", String((e && e.message) || e)); return false; } }
