// The email one reminder becomes. The wording of an automatic reminder comes from js/reminder-templates.js.
import T from "../../js/reminder-templates.js";
import S from "../../js/reminder-schedule.js";
import { esc } from "./homework-email.mjs";
const site = () => process.env.SITE_URL || "https://plainsightpracticeadvisory.com";
const same = (a, b) => String(a).toLowerCase().replace(/[^a-z0-9]/g, "") === String(b).toLowerCase().replace(/[^a-z0-9]/g, "");
const head = (t) => `<p style="margin:0 0 6px;color:#8C6D42;font-size:12px;letter-spacing:1px;text-transform:uppercase;">${t}</p>`;

// `library` is the list of document titles in the portal. A document is linked only when it is really there.
export function build(r, library = []) {
  const t = T.find(r.template_key) || {}, docs = t.docs || [], has = (d) => library.some((x) => same(x, d) || String(x).toLowerCase().startsWith(d.toLowerCase() + " \u2014"));
  const P = 'style="font-size:16px;line-height:1.6;color:#4A5568;margin:0 0 18px;"', A = 'style="color:#8C6D42;font-weight:bold;"';
  const parts = [t.goal && `<p ${P}>${esc(t.goal)}</p>`,
    t.agenda && head(t.category === "marketing" ? "What to do" : "What to cover") + `<ul style="font-size:16px;line-height:1.55;color:#4A5568;margin:0 0 20px;padding-left:20px;">${t.agenda.map((a) => `<li style="margin-bottom:7px;">${esc(a)}</li>`).join("")}</ul>`,
    r.notes && (t.key ? head("Your note") : "") + `<p ${P}>${esc(r.notes)}</p>`,
    docs.length && head(docs.length > 1 ? "Documents" : "Document") + `<p ${P}>${docs.map((d) => has(d) ? `<a ${A} href="${site()}/resources.html">${esc(d)}</a>` : `<strong>${esc(d)}</strong>`).join("<br>")}<br><span style="font-size:14px;color:#6B7280;">${docs.length > 1 ? "They are" : "It is"} in your printed Active Documents Supplement${docs.every(has) ? " and on your Resources page" : ""}.</span></p>`,
    t.link && `<p style="margin:0 0 22px;"><a href="${site()}${t.link.href}" style="background:#B8935F;color:#0F1E2E;text-decoration:none;font-weight:bold;padding:13px 24px;border-radius:4px;display:inline-block;">${esc(t.link.label)}</a></p>`];
  return { subject: r.title, htmlContent: `<div style="font-family:Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;color:#151B23;">
  <div style="background:#0F1E2E;padding:24px 32px;text-align:center;font-family:Georgia,serif;color:#fff;font-size:20px;">Plain Sight <span style="color:#D9BD90;font-family:Helvetica,Arial,sans-serif;font-size:11px;letter-spacing:3px;">PRACTICE ADVISORY</span></div>
  <div style="padding:28px 32px;"><h1 style="font-family:Georgia,serif;font-weight:normal;font-size:23px;color:#0F1E2E;margin:0 0 14px;">${esc(r.title)}</h1>
  ${parts.filter(Boolean).join("\n  ")}
  <p style="border-top:1px solid #E5E0D6;padding-top:14px;color:#6B7280;font-size:13px;line-height:1.6;margin:0;">${esc(S.describe(r))}. <a href="${site()}/reminders.html" style="color:#6B7280;">Change the time or who gets it, or pause it</a>.</p></div></div>` };
}

// A 30-minute calendar entry at the reminder's own time.
export function ics(r, p) {
  const z = (n) => String(n).padStart(2, "0"), at = `${p.year}${z(p.month)}${z(p.day)}T${String(r.time_local || "07:00").slice(0, 5).replace(":", "")}00`, safe = (x) => String(x).replace(/([,;\\])/g, "\\$1").replace(/\r?\n/g, "\\n");
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Plain Sight Practice Advisory//Reminders//EN", "BEGIN:VEVENT", `UID:${r.id}-${at}@plainsightpracticeadvisory.com`, `DTSTAMP:${at}`,
    `DTSTART;TZID=America/New_York:${at}`, "DURATION:PT30M", "SUMMARY:" + safe(r.title), "DESCRIPTION:" + safe(r.notes || "Plain Sight Practice Advisory reminder"), "END:VEVENT", "END:VCALENDAR"].join("\r\n");
}
