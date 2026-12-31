// When a reminder is due, and how to say its schedule in words. The ONLY copy: the Reminders page and
// reminder-dispatch.mjs both use it. Times are Eastern all year (Intl handles daylight saving).
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.MeridianReminders = api;
})(typeof self !== "undefined" ? self : this, function () {
  var DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  function partsInTZ(date, tz) {
    var o = {}, f = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "long", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23" });
    f.formatToParts(date).forEach(function (p) { o[p.type] = p.value; });
    return { year: +o.year, month: +o.month, day: +o.day, weekday: DAYS.indexOf(o.weekday), hour: +o.hour % 24, minute: +o.minute };
  }
  function minutes(t) { var x = String(t || "07:00").split(":"); return +x[0] * 60 + (+x[1] || 0); }
  function list(r) { return r.byweekday && r.byweekday.length ? r.byweekday : null; }
  // The months a date-based reminder runs in, worked out from its first month.
  function months(r) {
    var every = { monthly: 1, quarterly: 3, biannual: 6, yearly: 12 }[r.frequency], out = [];
    for (var m = ((r.month_of_year || 1) - 1) % every + 1; m <= 12; m += every) out.push(m);
    return out;
  }
  function onDay(r, p) {
    var w = list(r);
    if (r.frequency === "daily" || r.frequency === "custom") return !w || w.indexOf(p.weekday) !== -1;
    if (r.frequency === "weekly") return (w ? w[0] : 1) === p.weekday;
    if (["monthly", "quarterly", "biannual", "yearly"].indexOf(r.frequency) === -1) return false;
    var last = new Date(Date.UTC(p.year, p.month, 0)).getUTCDate();   // the 31st means the last day of a short month
    return (r.frequency === "monthly" || months(r).indexOf(p.month) !== -1) && p.day === Math.min(r.day_of_month || 1, last);
  }
  // Due from its set time and for `within` minutes after, so one missed run doesn't lose a reminder. The sender's
  // record of what went out stops a second copy.
  function isDue(r, date, within) {
    if (!r || r.active === false) return false;
    var p = partsInTZ(date, r.timezone || "America/New_York"), late = p.hour * 60 + p.minute - minutes(r.time_local);
    if (late < 0 || late >= (within || 60) || !onDay(r, p)) return false;
    var changed = Date.parse(r.updated_at || r.created_at || 0) || 0;  // set up after today's time: wait for the next one
    return changed <= date.getTime() - late * 60000;
  }
  function ord(n) { return n + (n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"); }
  function and(a) { return a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]; }
  function describe(r) {
    var m = minutes(r.time_local), h = Math.floor(m / 60), at = " at " + (h % 12 || 12) + ":" + ("0" + m % 60).slice(-2) + (h < 12 ? " AM" : " PM") + " Eastern", w = list(r), d = r.day_of_month || 1;
    switch (r.frequency) {
      case "daily": case "custom":
        w = w && w.slice().sort();
        return (!w || w.length === 7 ? "Every day" : w.join() === "1,2,3,4,5" ? "Monday to Friday" : "Every " + and(w.map(function (x) { return DAYS[x]; }))) + at;
      case "weekly": return "Every " + DAYS[w ? w[0] : 1] + at;
      case "monthly": return "The " + ord(d) + " of every month" + at;
      case "quarterly": case "biannual": case "yearly": return and(months(r).map(function (x) { return MONTHS[x - 1] + " " + d; })) + at;
      default: return "";
    }
  }
  return { TZ: "America/New_York", isDue: isDue, describe: describe, partsInTZ: partsInTZ, MONTHS: MONTHS, DAYS: DAYS };
});
