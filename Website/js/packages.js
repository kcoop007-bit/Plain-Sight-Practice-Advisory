// What each package is, what it costs and what it includes. The ONLY copy: Become a Client, the
// practice's membership page, the Accounts page and the payment functions all read this file, so they can't disagree.
//
// "adds" is what a package has on top of the one before it. What someone gains or gives up by moving is worked
// out from these lists, never typed. A line with ready:false is not shown anywhere until it is true.
// To change a price: change fee or monthly here and add the old amount to pastFees or pastMonthly, so people who
// paid it are still recognised. The new price must also exist in Stripe, and the payment links in
// js/pricing-config.js must point to it.
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api; // node
  root.PlainSightPackages = api;                                         // browser
})(typeof self !== "undefined" ? self : this, function () {
  var ORDER = ["bronze", "silver", "gold"];
  var P = {
    bronze: {
      label: "Bronze", name: "The Playbook", fee: 79500, monthly: 0, pastFees: [49500],
      fit: "You want the whole system in writing, and your team will put it in place on its own.",
      adds: [
        { text: "The complete Implant Practice Playbook, printed and mailed to you" },
        { text: "The Active Documents Supplement, mailed with it: 67 scripts, worksheets, letters and consent forms, ready to copy" },
        { text: "The daily, weekly and monthly schedule for running the system" }
      ],
      without: "There is no client portal, online tracking or training from us."
    },
    silver: {
      label: "Silver", name: "Playbook + Platform", fee: 295000, monthly: 59500, pastMonthly: [39500],
      fit: "Someone on your team will lead the training, and you want the tools to keep it on track.",
      adds: [
        { text: "Your private client portal, with one login for your manager and one for the owner" },
        { text: "A 45-minute video call with us to get started" },
        { text: "The materials for all nine training sessions, as automatic presentations or to lead yourself, at your own pace" },
        { text: "Your goals and monthly numbers, tracked against where you started" },
        { text: "A short homework entry after each session, so the owner can see progress" },
        { text: "A library of every document to print from" },
        { text: "Email support" },
        { text: "Automatic reminders for your team's tasks, such as huddles, reviews and patient letters, plus any you add yourself" }
      ],
      without: "Your own team runs the sessions. We don't come to your office. The portal, documents and tools are the same as Gold's."
    },
    gold: {
      label: "Gold", name: "Premium, On-Site Implementation", fee: 1450000, monthly: 295000, pastFees: [950000], pastMonthly: [250000],
      extra: "plus travel", extraNote: "Travel to your office is billed separately.",
      fit: "You want us to train your team and stay with you while the system takes hold.",
      adds: [
        { text: "A Plain Sight specialist who trains your team" },
        { text: "All nine sessions led for you: six in your office and three by video" },
        { text: "Specialist support every month" },
        { text: "A strategy review by phone every quarter" },
        { text: "Priority access when you need us" }
      ],
      without: ""
    }
  };
  function rank(t) { return ORDER.indexOf(t); }
  function lines(t) { return P[t].adds.filter(function (x) { return x.ready !== false; }).map(function (x) { return x.text; }); }
  // Everything in the packages above `low`, up to and including `high`.
  function between(low, high) { return ORDER.slice(rank(low) + 1, rank(high) + 1).reduce(function (a, t) { return a.concat(lines(t)); }, []); }
  function money(cents) { return "$" + (cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0 }); }
  function fees(t) { return [P[t].fee].concat(P[t].pastFees || []); }
  function isMonthly(t, cents) { return [P[t].monthly].concat(P[t].pastMonthly || []).indexOf(cents) !== -1; }
  // Which package a one-time amount belongs to, today's price or an older one.
  function tierOfFee(cents) { return ORDER.filter(function (t) { return fees(t).indexOf(cents) !== -1; })[0] || null; }
  // Which package was bought, from the lines of a checkout. Monthly lines are skipped: one package's month can equal another's fee.
  function tierOfItems(items) { return (items || []).map(function (it) { var p = it.price || {}; return p.type === "recurring" || p.recurring ? null : tierOfFee(p.unit_amount); }).filter(Boolean)[0] || null; }
  // The one-time fee inside what someone paid at checkout, which may include a first month.
  function feeIn(t, total) { return fees(t).filter(function (f) { return total === f || isMonthly(t, total - f); })[0] || P[t].fee; }
  return { fees: fees, isMonthly: isMonthly, tierOfFee: tierOfFee, tierOfItems: tierOfItems, feeIn: feeIn, ORDER: ORDER, PACKAGES: P, rank: rank, lines: lines, between: between, money: money };
});
