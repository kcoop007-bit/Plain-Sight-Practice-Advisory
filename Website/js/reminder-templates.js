// The automatic reminders, the same for Silver and Gold. The ONLY copy: the portal loads them at first login, the
// Reminders page shows what each one says, and reminder-dispatch.mjs writes the email from here, so a wording change
// reaches everyone at once. The practice's own choices (time, recipient, pause) live in its saved rows.
//
// The rhythm and the agendas follow Playbook Chapter 06; the six letters and their codes follow the table in Chapter 05.
// "starts_after" is the session that teaches the tool (Implementation Manual). Nothing is emailed before that session.
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.MeridianReminderTemplates = api;
})(typeof self !== "undefined" ? self : this, function () {
  var GOALS = { label: "Open Goals & KPIs", href: "/goals.html" };

  var CADENCE = [
    { key: "daily-huddle", title: "Daily huddle", frequency: "daily", byweekday: [1, 2, 3, 4, 5], time_local: "07:45", starts_after: 3,
      goal: "Ten minutes, standing up. Every implant candidate on today's schedule leaves the huddle with a named owner and a first sentence.",
      agenda: ["Yesterday's number against the quarterly key result.",
        "Today's schedule: who has a missing tooth, a failing bridge, a partial, a denture reline, or a \u201cthinking about it\u201d note?",
        "Who opens each of those conversations, and with what first line?",
        "Today's consults: who is the treatment coordinator, is the take-home folder built, and is the financing precheck done?",
        "Anything that would stop a patient from saying yes today.",
        "One win from yesterday."],
      docs: ["Daily Huddle Scorecard"] },
    { key: "weekly-alignment", title: "Weekly alignment huddle", frequency: "weekly", byweekday: [1], time_local: "08:00", starts_after: 2, link: GOALS,
      goal: "Fifteen minutes with the doctor in the room, to see whether the numbers are moving.",
      agenda: ["What number moved?", "What is blocking us?", "Who owns the fix, and by when?", "Name one win out loud, and who earned it.", "Fill in the log during the meeting, not afterward."],
      docs: ["Weekly Alignment Log"] },
    { key: "monthly-review", title: "Monthly session: rehearse, then find the bottleneck", frequency: "monthly", day_of_month: 1, time_local: "08:00", starts_after: 3, link: GOALS,
      goal: "Sixty minutes with the team. Pick a time this week if today doesn't work.",
      agenda: ["Role-play, 30 minutes: one scenario from the rotation, out loud, in pairs.",
        "Funnel review, 20 minutes: conversations opened, consults booked, cases accepted. Which stage is the bottleneck this month?",
        "Incentive payout and recognition, 10 minutes."],
      docs: ["Monthly Review Sheet"] },
    { key: "quarterly-tracker", title: "Quarterly reset", frequency: "quarterly", month_of_year: 1, day_of_month: 1, time_local: "08:00", starts_after: 3, link: GOALS,
      goal: "Ninety minutes with the full team. Put it on the calendar this week.",
      agenda: ["Score last quarter's key results: hit, missed or abandoned (15 minutes).",
        "What did we learn about where our system breaks? (15 minutes)",
        "Set up to three objectives for next quarter. Each key result gets a number, an owner and a due date (30 minutes).",
        "Script refresh: what's landing, and what's stalling? (20 minutes)",
        "Assign owners, and put every recurring task on the calendar (10 minutes)."],
      docs: ["Quarterly Agenda (90 minutes)", "Quarterly Clinical Milestone Tracker"] },
    { key: "yearly-vision", title: "Annual session: vision and offer", frequency: "yearly", month_of_year: 1, day_of_month: 8, time_local: "08:00", starts_after: 2,
      goal: "Half a day with the full team, to decide what the next twelve months are for. Choose a day the office is closed if you can.",
      agenda: ["Rebuild the vision (90 minutes).",
        "Rebuild the offer: technology, pricing, payment solutions and the one-sentence answer (90 minutes).",
        "Plan a competency check for every team member, about 45 minutes each. It doesn't have to be the same day."],
      docs: ["Shared Purpose & Vision Alignment Worksheet", "Your Offer Worksheet", "Staff Education Competency Check"] }
  ].map(function (t) { t.category = "goals_kpi"; return t; });

  // One reminder for each patient group. The report runs every quarter; the groups are spread so that only two go
  // out in a month: [key, letter, title, who they are, codes, month of the quarter, day, extra line].
  var LETTERS = [
    ["pool-extraction", 1, "patients who had a tooth removed", "They may be candidates for a graft, an implant or both.", ["D7140", "D7210"], 1, 5],
    ["pool-socket-graft", 5, "patients whose socket was grafted", "They may be candidates for an implant. The site was preserved for one.", ["D7953"], 1, 19],
    ["pool-partial", 2, "patients with a partial denture", "They still have teeth, so they may be candidates for a single implant or several.",
      ["D5211", "D5212", "D5213", "D5214", "D5225", "D5226", "D5281", "D5282", "D5283", "D5284", "D5286"], 2, 5],
    ["pool-partial-reline", 2, "patients whose partial was relined", "They may be candidates for a single implant or several.", ["D5740", "D5741", "D5760", "D5761"], 2, 19, "Keep D5760 and D5761 in the report. They are the laboratory relines, and they are easy to miss."],
    ["pool-denture", 3, "patients with a complete denture", "They may be candidates for an overdenture or full-arch treatment.", ["D5110", "D5120"], 3, 5],
    ["pool-denture-reline", 6, "patients whose complete denture was relined", "They may be candidates for an overdenture or full-arch treatment. A reline means the bone is still shrinking.", ["D5730", "D5731", "D5750", "D5751"], 3, 19,
      "Keep D5750 and D5751 in the report. They are the laboratory relines, and they are easy to miss."]
  ].map(function (l) {
    return { key: l[0], title: "Mail Letter " + l[1] + ": " + l[2], category: "marketing", frequency: "quarterly", month_of_year: l[5], day_of_month: l[6], time_local: "08:00", starts_after: 3,
      goal: l[3],
      agenda: ["In your practice software, run a report for " + (l[4].length > 1 ? "these codes: " : "this code: ") + l[4].join(", ") + "."].concat(l[7] || [],
        ["The first time, go back as far as your records allow. After that, start from your last report.",
          "Put your letterhead on the letter, personalize the first line if your software allows it, and keep the P.S.",
          "Write down how many you mailed and the date."]),
      docs: ["Letter Template " + l[1]] };
  });

  var ALL = CADENCE.concat(LETTERS);
  function find(key) { return ALL.filter(function (t) { return t.key === key; })[0] || null; }
  // What is saved for the practice: the schedule only. The wording stays here.
  function toRow(t) {
    return { template_key: t.key, title: t.title, category: t.category, frequency: t.frequency, byweekday: t.byweekday || null,
      day_of_month: t.day_of_month || null, month_of_year: t.month_of_year || null, time_local: t.time_local, starts_after: t.starts_after };
  }
  return { ALL: ALL, CADENCE: CADENCE, LETTERS: LETTERS, find: find, rows: function () { return ALL.map(toRow); } };
});
