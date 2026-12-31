// Powers admin.html: the admin "Accounts" hub. Lists every registered account;
// each one links to its own page (account.html?user=<id>) where access controls
// and that account's Goals & KPIs live. Admin-only.
(function () {
  var client, statusEl;

  async function main() {
    client = window.getSupabaseClient && window.getSupabaseClient();
    if (!client) { show("#not-configured"); hide("#loading"); return; }

    var auth = await window.MeridianAuth.requireLogin("/login.html");
    if (!auth.user) return;

    hide("#loading");
    if (!auth.profile || auth.profile.role !== "admin") { show("#denied"); return; }

    show("#panel");
    statusEl = document.getElementById("status");
    await render();
  }

  function show(sel) { var el = document.querySelector(sel); if (el) el.style.display = ""; }
  function hide(sel) { var el = document.querySelector(sel); if (el) el.style.display = "none"; }
  function setStatus(msg, color) { if (statusEl) { statusEl.textContent = msg || ""; statusEl.style.color = color || "var(--text-faint)"; } }

  async function render() {
    var profilesRes = await client.from("profiles").select("*").order("email", { ascending: true });
    if (profilesRes.error) { setStatus("Could not load accounts: " + profilesRes.error.message, "#B4423C"); return; }

    var listEl = document.getElementById("user-list");
    listEl.innerHTML = "";

    // What needs Kevin, beside each name. A lookup that fails is said out loud, so a quiet list is never a false all-clear.
    var got = await Promise.all([client.rpc("homework_overview"), client.from("memberships").select("*").order("created_at", { ascending: false }), client.from("practice_owners").select("*"), client.from("practice_billing").select("*"),
      client.from("membership_requests").select("*").is("handled_at", null), client.from("account_reminders").select("*"), client.from("client_sessions").select("user_id,session_number,starts_at,ends_at").lt("starts_at", new Date().toISOString())]);
    if (got.some(function (r) { return r.error; })) setStatus("Some alerts could not be loaded, so this list may be missing some.", "#B4423C");
    var hw = {}, orders = {}, owners = {}, bronze = [], emails = {}, bills = {};
    (got[3].data || []).forEach(function (b) { bills[b.practice_id] = b; });
    var A = window.PlainSightAlerts, asks = {}, held = {}, done = A.doneMap(got[5].data);
    (got[4].data || []).forEach(function (r) { (asks[r.practice_id] = asks[r.practice_id] || []).push(A.forRequest(r)); });
    (got[6].data || []).forEach(function (s) { (held[s.user_id] = held[s.user_id] || []).push(s); });
    (got[0].data || []).forEach(function (h) { hw[h.practice_id] = h; });
    (got[1].data || []).forEach(function (o) { if (o.user_id) (orders[o.user_id] = orders[o.user_id] || []).push(o); else bronze.push(o); });
    (got[2].data || []).forEach(function (o) { owners[o.owner_id] = o.practice_id; });
    profilesRes.data.forEach(function (p) { emails[p.id] = p.practice_name || p.email; });

    var rows = profilesRes.data.map(function (p) {
      var a = p.role === "admin" || p.is_active === false ? [] : owners[p.id] ? [] : (asks[p.id] || []).concat(A.offerSilver(p, held[p.id], bills[p.id], done) ? [{ level: "red", text: "Nine sessions done: offer Silver" }] : [], A.forAccount(p, hw[p.id], orders[p.id], bills[p.id]));
      return { name: p.email || "", alerts: a, el: renderAccount(p, a, owners[p.id] && emails[owners[p.id]]) };
    }).concat(bronze.map(function (o) {
      var a = (A.callBuyer(o, done) ? [{ level: "red", text: "Call: their Playbook has arrived" }] : []).concat(A.forOrder(o));
      return { name: o.email || "", alerts: a, el: renderOrder(o, a) };
    }));
    function red(r) { return r.alerts.filter(function (x) { return x.level === "red"; }).length; }
    rows.sort(function (a, b) { return red(b) - red(a) || a.name.localeCompare(b.name); });
    var n = rows.filter(red).length;
    document.getElementById("alert-count").textContent = n ? n + (n === 1 ? " account needs" : " accounts need") + " you. They are listed first." : "Nothing needs you right now.";
    rows.forEach(function (r) { listEl.appendChild(r.el); });
  }

  // A Bronze buyer has an order and no account.
  function renderOrder(o, alerts) {
    var card = document.createElement("a"); card.className = "card user-card acct"; card.href = "/account.html?order=" + o.id;
    var left = document.createElement("div"), name = document.createElement("div"), meta = document.createElement("div");
    name.style.fontWeight = "600"; name.textContent = o.email || o.ship_name || "(no email)"; left.appendChild(name);
    meta.className = "muted"; meta.textContent = [o.ship_practice || o.ship_name, (o.tier === "bronze" ? "Bronze order" : o.tier + " order, no account linked")].filter(Boolean).join(" · "); left.appendChild(meta);
    left.appendChild(window.PlainSightAlerts.tags(alerts)); card.appendChild(left);
    var open = document.createElement("span"); open.className = "btn btn-outline-dark btn-sm"; open.textContent = "Open order →"; card.appendChild(open);
    return card;
  }

  function renderAccount(p, alerts, ownerOf) {
    var isAdmin = p.role === "admin";

    var card = document.createElement("a");
    card.className = "card user-card acct";
    card.href = "/account.html?user=" + p.id;

    var left = document.createElement("div");
    var name = document.createElement("div");
    name.style.fontWeight = "600";
    name.textContent = p.email || "(no email)";
    left.appendChild(name);
    var meta = document.createElement("div");
    meta.className = "muted";
    meta.textContent = [p.full_name, p.practice_name, p.client_type ? p.client_type.toUpperCase() : null, ownerOf ? "Owner login for " + ownerOf : null]
      .filter(Boolean).join(" · ") || "—";
    left.appendChild(meta);

    left.appendChild(window.PlainSightAlerts.tags(alerts));
    card.appendChild(left);

    var right = document.createElement("div");
    right.style.cssText = "display:flex; align-items:center; gap:12px; flex-wrap:wrap;";

    if (isAdmin) {
      var badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = "Admin";
      right.appendChild(badge);
    } else if (p.is_active === false) {
      var pill = document.createElement("span");
      pill.className = "revoked-pill";
      pill.textContent = "Deactivated";
      right.appendChild(pill);
    }

    var open = document.createElement("span");
    open.className = "btn btn-outline-dark btn-sm";
    open.textContent = "Open account →";
    right.appendChild(open);

    card.appendChild(right);
    return card;
  }

  document.addEventListener("DOMContentLoaded", main);
})();
