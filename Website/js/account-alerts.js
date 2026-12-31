// What needs attention on an account, worked out once for the Accounts list and the account page.
// Red needs Kevin. Tan is worth knowing.
window.PlainSightAlerts = (function () {
  function forOrder(o) {
    var a = [];
    if (o.paid_at && o.needs_books && !o.shipped_at) {
      a.push({ level: "red", text: "Playbook not shipped" });
      if (!o.address_at) a.push({ level: "red", text: "No mailing address" });
    }
    if (!o.paid_at) a.push({ level: "tan", text: "Payment not received" });
    return a;
  }
  // Two calls worth making, worked out from dates. `done` holds the ones already marked, as "kind:id".
  // Books take a few days to arrive, so four weeks after shipping is about three weeks after delivery.
  function callBuyer(o, done) { return !o.user_id && !!o.paid_at && !!o.shipped_at && Date.now() - Date.parse(o.shipped_at) >= 28 * 86400000 && !done["call_buyer:" + o.id]; }
  // All nine numbered sessions are booked and past.
  function offerSilver(p, sessions, bill, done) {
    if (p.membership_tier !== "gold" || (bill && bill.next_tier) || done["offer_silver:" + p.id]) return false;
    var past = {}; (sessions || []).forEach(function (s) { if (s.session_number >= 1 && s.session_number <= 9 && Date.parse(s.ends_at || s.starts_at) < Date.now()) past[s.session_number] = 1; });
    return Object.keys(past).length === 9;
  }
  function doneMap(rows) { var d = {}; (rows || []).forEach(function (r) { d[r.kind + ":" + r.subject_id] = 1; }); return d; }
  function forRequest(r) { return { level: "red", text: r.refund_from ? "Refund due" : r.want === "stop" ? "Asked to stop " + new Date(r.created_at).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" }) : r.want === "talk" ? "Wants to talk about membership" : "Wants to talk about " + (r.want === "gold" ? "Gold" : "Silver") }; }
  function forAccount(p, hw, orders, bill) {
    var a = [], names = { bronze: "Bronze", silver: "Silver", gold: "Gold" };
    if (bill && (bill.status === "past_due" || bill.status === "unpaid")) a.push({ level: "red", text: "Monthly payment failed" });
    if (bill && bill.status === "canceled") a.push({ level: "red", text: "Monthly charge ended" });
    if (bill && bill.next_tier) { var on = new Date(bill.change_at).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" }); a.push({ level: "tan", text: bill.next_tier === p.membership_tier ? "Monthly charge ends " + on : "Moves to " + names[bill.next_tier] + " " + on }); }
    (orders || []).forEach(function (o) { a = a.concat(forOrder(o)); });
    var portal = p.membership_tier === "silver" || p.membership_tier === "gold";
    if (hw && hw.call_open) a.push({ level: "red", text: "Call the owner: " + hw.missed_in_a_row + " homework missed" });
    else if (hw && hw.missed_in_a_row) a.push({ level: "tan", text: hw.missed_in_a_row + " homework missed" });
    else if (hw && hw.last_status === "not_done") a.push({ level: "tan", text: "Homework not done yet" });
    if (portal && !p.account_created_at) a.push({ level: "tan", text: "Account not created" });
    else if (hw && !hw.baselines_in) a.push({ level: "tan", text: "No baseline numbers" });
    return a;
  }
  function tags(list) {
    var d = document.createElement("div"); d.className = "al";
    list.forEach(function (x) { var s = document.createElement("span"); if (x.level === "red") s.className = "red"; s.textContent = x.text; d.appendChild(s); });
    return d;
  }
  return { callBuyer: callBuyer, offerSilver: offerSilver, doneMap: doneMap, forRequest: forRequest, forOrder: forOrder, forAccount: forAccount, tags: tags };
})();
