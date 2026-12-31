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
  function forAccount(p, hw, orders) {
    var a = [];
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
  return { forOrder: forOrder, forAccount: forAccount, tags: tags };
})();
