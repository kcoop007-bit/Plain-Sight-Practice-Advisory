// The three short emails the open portal sends: reminder to the manager, alert to Plain Sight, invitation to the owner.
export const SESSIONS = ["The Biology, and How We Say It", "Purpose, Offer & Your Numbers", "Finding the Patients You Already Have", "The Consult: Knowing & Presenting", "Scheduling, Coding & the Money",
  "Case Selection & Treatment Planning", "Surgery Day: Kit, Guide & Protocol", "Restorations & Labs", "Keeping It: Peri-Implantitis & Full-Arch"];
const site = () => process.env.SITE_URL || "https://plainsightpracticeadvisory.com";
export const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export function wrap(paras, label, url) {
  return `<div style="font-family:Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;color:#151B23;">
  <div style="background:#0F1E2E;padding:28px 32px;text-align:center;font-family:Georgia,serif;color:#fff;font-size:22px;">Plain Sight <span style="color:#D9BD90;font-family:Helvetica,Arial,sans-serif;font-size:11px;letter-spacing:3px;">PRACTICE ADVISORY</span></div>
  <div style="padding:32px;">${paras.map((p) => `<p style="font-size:16px;line-height:1.6;color:#4A5568;margin:0 0 16px;">${p}</p>`).join("")}
  <p style="margin:26px 0;"><a href="${esc(url)}" style="background:#B8935F;color:#0F1E2E;text-decoration:none;font-weight:bold;padding:14px 26px;border-radius:4px;display:inline-block;">${label}</a></p></div></div>`;
}
export function reminder(p) {
  const s = p.first_unsent;
  return { subject: `Your Session ${s} homework entry is waiting`, htmlContent: wrap([
    `The entry for Session ${s}, ${esc(SESSIONS[s - 1])}, isn't in yet. It takes about a minute.`,
    `If something got in the way, choose “Not done yet” and tell us what it was. Your next session goes ahead either way.`], "Make the entry", site() + "/sessions.html") };
}
export function alert(p) {
  const who = p.practice_name || p.email;
  return { subject: `Call the owner of ${who}: ${p.missed_in_a_row} homework entries missed in a row`, htmlContent: wrap([
    `<strong>${esc(who)}</strong> has missed ${p.missed_in_a_row} entries in a row, most recently Session ${p.last_missed}, and hasn't said why.`,
    `Owner: ${esc(p.clinician_name || "name not on file")}${p.clinician_cell ? ", " + esc(p.clinician_cell) : ""}${p.owner_email ? ", " + esc(p.owner_email) : ""}`], "Open homework", site() + "/homework.html") };
}
export function ownerInvite(practice, link) {
  return { subject: "Your Plain Sight owner login", htmlContent: wrap([
    `You now have your own login for ${esc(practice || "your practice")}. It shows your team's homework entries and goals as your office manager makes them, and opens every session's materials.`,
    `Choose a password to open it.`], "Create your login", link) };
}
export async function send(to, m) {
  const r = await fetch("https://api.brevo.com/v3/smtp/email", { method: "POST",
    headers: { "api-key": process.env.BREVO_API_KEY, "Content-Type": "application/json", accept: "application/json" },
    body: JSON.stringify({ sender: { email: process.env.REMINDER_FROM_EMAIL || "clientdevelopment@plainsightpracticeadvisory.com", name: process.env.REMINDER_FROM_NAME || "Plain Sight Practice Advisory" }, to: [{ email: to }], ...m }) });
  if (!r.ok) throw new Error("Brevo: " + r.status);
}
