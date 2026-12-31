// Unit tests for reminder scheduling.  Run: node js/reminder-schedule.test.js
var assert = require("assert");
var R = require("./reminder-schedule.js");

// Helper: a Date that is a given wall-clock hour in ET on a known date.
// 2026-07-06 is a Monday; 2026-07-01 is a Wednesday (quarter/half-year start).
// We pass explicit UTC and let the TZ logic convert. In summer ET = UTC-4.
// ET offset from UTC: 4h during EDT (~Mar–Oct), 5h during EST (winter).
function etDate(y, m, d, hourET) { var off = (m >= 3 && m <= 10) ? 4 : 5; return new Date(Date.UTC(y, m - 1, d, hourET + off, 0, 0)); }

var tests = [
  ["daily with no weekdays fires every day at its hour", function () {
    var r = { frequency: "daily", time_local: "07:00", active: true };
    assert.strictEqual(R.isDue(r, etDate(2026, 7, 6, 7)), true);
    assert.strictEqual(R.isDue(r, etDate(2026, 7, 6, 8)), false); // wrong hour
  }],
  ["daily restricted to weekdays only fires on those days", function () {
    var r = { frequency: "daily", time_local: "07:00", byweekday: [1, 3, 5], active: true }; // Mon/Wed/Fri
    assert.strictEqual(R.isDue(r, etDate(2026, 7, 6, 7)), true);  // Mon
    assert.strictEqual(R.isDue(r, etDate(2026, 7, 7, 7)), false); // Tue
  }],
  ["weekly fires on its chosen weekday", function () {
    var r = { frequency: "weekly", time_local: "07:00", byweekday: [1], active: true }; // Monday
    assert.strictEqual(R.isDue(r, etDate(2026, 7, 6, 7)), true);  // Mon
    assert.strictEqual(R.isDue(r, etDate(2026, 7, 8, 7)), false); // Wed
  }],
  ["monthly fires on the 1st", function () {
    var r = { frequency: "monthly", time_local: "07:00", day_of_month: 1, active: true };
    assert.strictEqual(R.isDue(r, etDate(2026, 7, 1, 7)), true);
    assert.strictEqual(R.isDue(r, etDate(2026, 7, 2, 7)), false);
  }],
  ["quarterly fires only on the 1st of Jan/Apr/Jul/Oct", function () {
    var r = { frequency: "quarterly", time_local: "07:00", day_of_month: 1, active: true };
    assert.strictEqual(R.isDue(r, etDate(2026, 7, 1, 7)), true);  // Jul 1
    assert.strictEqual(R.isDue(r, etDate(2026, 8, 1, 7)), false); // Aug 1
  }],
  ["biannual fires on Jan 1 and Jul 1", function () {
    var r = { frequency: "biannual", time_local: "07:00", active: true };
    assert.strictEqual(R.isDue(r, etDate(2026, 7, 1, 7)), true);  // Jul 1
    assert.strictEqual(R.isDue(r, etDate(2026, 1, 1, 7)), true);  // Jan 1 (winter, handled by TZ)
    assert.strictEqual(R.isDue(r, etDate(2026, 4, 1, 7)), false); // Apr 1
  }],
  ["inactive reminders never fire", function () {
    var r = { frequency: "daily", time_local: "07:00", active: false };
    assert.strictEqual(R.isDue(r, etDate(2026, 7, 6, 7)), false);
  }],
  ["the set minute counts, and a late run still catches it for an hour", function () {
    var r = { frequency: "daily", time_local: "07:45", active: true }, at = function (h, m) { return new Date(etDate(2026, 7, 6, h).getTime() + m * 60000); };
    assert.deepStrictEqual([at(7, 30), at(7, 45), at(8, 30), at(8, 45)].map(function (d) { return R.isDue(r, d); }), [false, true, true, false]);
    assert.strictEqual(R.isDue(Object.assign({ created_at: at(8, 0).toISOString() }, r), at(8, 15)), false);   // added after today's time
  }],
  ["yearly, and quarterly from a chosen month", function () {
    assert.strictEqual(R.isDue({ frequency: "yearly", month_of_year: 1, day_of_month: 8, time_local: "08:00" }, etDate(2026, 1, 8, 8)), true);
    assert.strictEqual(R.isDue({ frequency: "yearly", month_of_year: 1, day_of_month: 8, time_local: "08:00" }, etDate(2026, 2, 8, 8)), false);
    var q = { frequency: "quarterly", month_of_year: 2, day_of_month: 5, time_local: "08:00" };
    assert.deepStrictEqual([1, 2, 5, 8, 11, 12].map(function (m) { return R.isDue(q, etDate(2026, m, 5, 8)); }), [false, true, true, true, true, false]);
  }],
  ["the 31st means the last day of a short month", function () {
    var r = { frequency: "monthly", day_of_month: 31, time_local: "08:00" };
    assert.deepStrictEqual([etDate(2026, 2, 28, 8), etDate(2026, 3, 28, 8), etDate(2026, 4, 30, 8)].map(function (d) { return R.isDue(r, d); }), [true, false, true]);
  }],
  ["describe says it in words", function () {
    assert.strictEqual(R.describe({ frequency: "daily", byweekday: [1, 2, 3, 4, 5], time_local: "07:45" }), "Monday to Friday at 7:45 AM Eastern");
    assert.strictEqual(R.describe({ frequency: "monthly", day_of_month: 22, time_local: "13:00" }), "The 22nd of every month at 1:00 PM Eastern");
    assert.strictEqual(R.describe({ frequency: "quarterly", month_of_year: 2, day_of_month: 5, time_local: "08:00" }), "February 5, May 5, August 5 and November 5 at 8:00 AM Eastern");
  }],
  ["every automatic reminder is complete, and names real documents", function () {
    var T = require("./reminder-templates.js"); global.window = {}; require("./supplement-sections.js");
    var names = JSON.stringify(global.window.SUPPLEMENT_SECTIONS);
    assert.strictEqual(T.ALL.length, 11);
    T.ALL.forEach(function (t) { assert.ok(t.goal && t.agenda.length && t.starts_after && R.describe(t), t.key); t.docs.forEach(function (d) { assert.ok(names.indexOf('"' + d) !== -1, d); }); });
    assert.ok(!/D\d{4}\s*(-|\u2013|to)\s*D/.test(JSON.stringify(T.ALL)));   // codes are listed one by one, never as a range
  }]
];

var passed = 0;
tests.forEach(function (t) {
  try { t[1](); passed++; console.log("  ✓ " + t[0]); }
  catch (e) { console.error("  ✗ " + t[0] + "\n    " + e.message); process.exitCode = 1; }
});
console.log("\n" + passed + "/" + tests.length + " passed");
