// Powers account.html: an admin's view of a single registered account, opened
// as account.html?user=<id> from the Accounts list. Shows the account's profile,
// its resource-access controls (Account active + per-scope), and a link to that
// account's Goals & KPIs. Writes profiles.is_active and the entitlements table;
// the RLS in supabase-schema-v2.sql makes changes take effect immediately.
// Admin-only.
(function () {
  var SCOPES = [
    { key: "general", label: "General" },
    { key: "gp", label: "GP resources" },
    { key: "specialist", label: "Specialist resources" }
  ];

  var client, statusEl, targetId, profile, ents = [];

  async function main() {
    client = window.getSupabaseClient && window.getSupabaseClient();
    if (!client) { show("#not-configured"); hide("#loading"); return; }

    var auth = await window.MeridianAuth.requireLogin("/login.html");
    if (!auth.user) return;

    hide("#loading");
    if (!auth.profile || auth.profile.role !== "admin") { show("#denied"); return; }

    targetId = new URLSearchParams(window.location.search).get("user");
    var orderId = new URLSearchParams(window.location.search).get("order");
    if (!targetId && !orderId) { show("#denied"); return; }

    show("#panel");
    statusEl = document.getElementById("status");
    if (!targetId) {                       // a Bronze buyer: an order and no account
      document.getElementById("profile-card").style.display = "none";
      document.getElementById("goals-link").closest(".card").style.display = "none";
      var o = await renderOrders("id", orderId);
      document.getElementById("acct-title").textContent = o ? o.email || o.ship_name || "Order" : "Order not found";
      document.getElementById("acct-sub").textContent = o ? (o.tier === "bronze" ? "Bronze order. No portal account." : "No account is linked to this order.") : "";
      return;
    }
    document.getElementById("goals-link").href = "/goals.html?user=" + targetId;

    await load();
    var made = new URLSearchParams(window.location.search).get("made");
    if (made && profile) setStatus(made === "emailed" ? "Login created. We've emailed them a link to choose a password." : "Done. They already had a login, so no email was sent.", "#2E7D4F");
  }

  function show(sel) { var el = document.querySelector(sel); if (el) el.style.display = ""; }
  function hide(sel) { var el = document.querySelector(sel); if (el) el.style.display = "none"; }
  function setStatus(msg, color) { if (statusEl) { statusEl.textContent = msg || ""; statusEl.style.color = color || "var(--text-faint)"; } }

  async function load() {
    var pRes = await client.from("profiles").select("*").eq("id", targetId).maybeSingle();
    if (pRes.error) { setStatus("Could not load account: " + pRes.error.message, "#B4423C"); return; }
    if (!pRes.data) { setStatus("Account not found.", "#B4423C"); return; }
    profile = pRes.data;

    var eRes = await client.from("entitlements").select("*").eq("user_id", targetId);
    if (eRes.error) { setStatus("Could not load access: " + eRes.error.message, "#B4423C"); return; }
    ents = eRes.data || [];

    renderProfile();
    renderAccess();
    renderBrief();
    renderOwner();
    renderPackage();
    renderOrders("user_id", targetId);
  }

  // One card per purchase: paid, shipped, and where it goes (schema v15).
  async function renderOrders(col, id) {
    var wrap = document.getElementById("order-cards"), r = await client.from("memberships").select("*").eq(col, id).order("created_at", { ascending: false });
    wrap.innerHTML = "";
    if (r.error) { setStatus("Could not load the order: " + r.error.message, "#B4423C"); return null; }
    r.data.forEach(function (o) { wrap.appendChild(orderCard(o)); });
    return r.data[0];
  }
  function orderCard(o) {
    var c = document.createElement("div"); c.className = "card user-card order";
    function draw() {
      c.textContent = "";
      var h = document.createElement("h3"); h.style.margin = "0"; h.textContent = (o.tier ? o.tier[0].toUpperCase() + o.tier.slice(1) : "") + " order"; c.appendChild(h);
      c.appendChild(window.PlainSightAlerts.tags(window.PlainSightAlerts.forOrder(o)));
      c.appendChild(box("Payment received", "paid_at")); c.appendChild(box("Playbook shipped", "shipped_at"));
      var a = document.createElement("address");
      if (o.address_at) [o.ship_name, o.ship_practice, o.ship_line1, o.ship_line2, o.ship_city + ", " + o.ship_state + " " + o.ship_zip].filter(Boolean).forEach(function (t) { var d = document.createElement("div"); d.textContent = t; a.appendChild(d); });
      else { a.className = "muted"; a.textContent = "No mailing address yet."; }
      c.appendChild(a);
      if (!o.user_id && o.paid_at && o.email) {
        c.appendChild(loginForm(o));
        client.from("account_reminders").select("*").eq("subject_id", o.id).then(function (g) {
          if (g.error || !window.PlainSightAlerts.callBuyer(o, window.PlainSightAlerts.doneMap(g.data))) return;
          var k = document.createElement("div"); k.className = "pk"; c.appendChild(k);
          window.PlainSightPackageBox.mount(k, { reminder: { kind: "call_buyer", id: o.id, text: "Their Playbook should have arrived about three weeks ago. Call to ask how it's going, and tell them what Silver adds." }, client: client, order: o, email: o.email, status: setStatus, done: function (d) { if (d.user_id) window.location.replace("/account.html?user=" + d.user_id + "&made=" + (d.emailed ? "emailed" : "linked")); } }); });
      }
    }
    function box(text, col) {
      var l = document.createElement("label"), i = document.createElement("input"), s = document.createElement("span"); i.type = "checkbox"; i.checked = !!o[col];
      s.textContent = text + (o[col] ? ", " + new Date(o[col]).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "");
      i.onchange = async function () {
        i.disabled = true; setStatus("Saving…"); var v = {}; v[col] = i.checked ? new Date().toISOString() : null;
        var r = await client.from("memberships").update(v).eq("id", o.id).select().maybeSingle();
        if (r.error || !r.data) { setStatus("Not saved: " + (r.error ? r.error.message : "you may be signed out."), "#B4423C"); i.checked = !i.checked; i.disabled = false; return; }
        o = r.data; setStatus("Saved.", "#2E7D4F"); draw();
      };
      l.appendChild(i); l.appendChild(s); return l;
    }
    draw(); return c;
  }

  // An order with no login: choose the package, confirm the address, and the buyer is emailed the link.
  function loginForm(o) {
    var f = document.createElement("form"); f.className = "add-login";
    var t = document.createElement("h4"); t.textContent = "Portal login"; f.appendChild(t);
    var l = document.createElement("label"), s = document.createElement("select"); l.textContent = "Package "; l.appendChild(s); f.appendChild(l);
    [["gold", "Gold"], ["silver", "Silver"]].forEach(function (x) { var e = document.createElement("option"); e.value = x[0]; e.textContent = x[1]; s.appendChild(e); });
    var ask = document.createElement("p"); ask.className = "muted"; f.appendChild(ask);
    var go = document.createElement("button"), no = document.createElement("button"), sure = false;
    go.className = "btn btn-primary btn-sm"; no.className = "btn btn-outline-dark btn-sm"; no.type = "button"; no.textContent = "Cancel"; f.appendChild(go); f.appendChild(no);
    function draw() {
      go.textContent = sure ? "Yes, create it and send the email" : "Create portal login"; no.style.display = sure ? "" : "none"; s.disabled = sure;
      ask.textContent = sure ? "This opens the " + s.options[s.selectedIndex].text + " portal for " + o.email + " and emails them a link to choose a password." : "This order has no portal login.";
    }
    no.onclick = function () { sure = false; draw(); };
    f.onsubmit = async function (e) {
      e.preventDefault();
      if (!sure) { sure = true; draw(); return; }
      go.disabled = no.disabled = true; setStatus("Creating the login…");
      var d = {}, ok = false;
      try {
        var ss = await client.auth.getSession();
        var q = await fetch("/.netlify/functions/add-login", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + ss.data.session.access_token }, body: JSON.stringify({ order_id: o.id, tier: s.value }) });
        ok = q.ok; d = await q.json();
      } catch (x) { ok = false; }
      if (ok) { window.location.replace("/account.html?user=" + d.user_id + "&made=" + (d.emailed ? "emailed" : "linked")); return; }
      setStatus(d.error || "Something went wrong. Press the button again.", "#B4423C"); go.disabled = no.disabled = false; sure = false; draw();
    };
    draw(); return f;
  }

  // What the practice has, what it pays each month, and the buttons to change it (schema v16).
  async function renderPackage() {
    var card = document.getElementById("package-card");
    if (profile.role === "admin" || !window.PlainSightPackages.PACKAGES[profile.membership_tier]) return;
    var own = await client.from("practice_owners").select("owner_id,practice_id").or("owner_id.eq." + targetId + ",practice_id.eq." + targetId);
    var mine = (own.data || []).filter(function (x) { return x.owner_id === targetId; })[0], boss = (own.data || []).filter(function (x) { return x.practice_id === targetId; })[0];
    card.style.display = "";
    if (mine) { card.innerHTML = '<h3>Package</h3><p class="muted">This is an owner login. <a href="/account.html?user=' + mine.practice_id + '">Change the package on the practice\'s account</a>.</p>'; return; }
    var mail = boss ? ((await client.from("profiles").select("email").eq("id", boss.owner_id).maybeSingle()).data || {}).email : null;
    var got = await Promise.all([client.from("account_reminders").select("*").eq("subject_id", targetId), client.from("client_sessions").select("session_number,starts_at,ends_at").eq("user_id", targetId), client.from("practice_billing").select("*").eq("practice_id", targetId).maybeSingle()]), A = window.PlainSightAlerts;
    var offer = !got.some(function (r) { return r.error; }) && A.offerSilver(profile, got[1].data, got[2].data, A.doneMap(got[0].data));
    window.PlainSightPackageBox.mount(card, { reminder: offer ? { kind: "offer_silver", id: targetId, text: "All nine sessions are done. Offer them Silver as the next step: they keep the portal and everything saved in it." } : null,
      client: client, practiceId: targetId, email: mail || profile.email, status: setStatus });
  }

  // The owner gets their own login, linked to this practice (schema v14).
  async function renderOwner() {
    if (profile.role === "admin" || ["silver", "gold"].indexOf(profile.membership_tier) === -1) return;
    var isOwner = await client.from("practice_owners").select("practice_id").eq("owner_id", targetId).maybeSingle();
    if (isOwner.error || isOwner.data) return;                       // not switched on yet, or this is an owner's login
    var r = await client.from("practice_owners").select("owner_id").eq("practice_id", targetId);
    var ids = (r.data || []).map(function (x) { return x.owner_id; });
    var p = ids.length ? await client.from("profiles").select("email").in("id", ids) : { data: [] };
    document.getElementById("owner-card").style.display = "";
    document.getElementById("owner-now").textContent = p.data && p.data.length ? "Owner: " + p.data.map(function (x) { return x.email; }).join(", ") : "No owner login yet. The owner sees progress and goals, and can't change them.";
    document.getElementById("owner-form").onsubmit = async function (e) {
      e.preventDefault(); setStatus("Creating the owner login…");
      var s = await client.auth.getSession();
      var q = await fetch("/.netlify/functions/add-owner", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + s.data.session.access_token },
        body: JSON.stringify({ practice_id: targetId, email: document.getElementById("owner-email").value.trim() }) });
      var d = await q.json().catch(function () { return {}; });
      setStatus(q.ok ? d.message : d.error || "Something went wrong.", q.ok ? "#2E7D4F" : "#B4423C");
      if (q.ok) renderOwner();
    };
  }

  // Onboarding Call Brief: summary of the client's onboarding + baseline answers
  // with suggested focus points. Built live from the saved answers (js/onboarding-brief.js).
  async function renderBrief() {
    if (profile.role === "admin" || !window.MeridianBrief) return;
    var card = document.getElementById("brief-card"), body = document.getElementById("brief-body");
    var r = await Promise.all([
      client.from("onboarding_responses").select("*").eq("user_id", targetId).maybeSingle(),
      client.from("kpi_baselines").select("*").eq("user_id", targetId).maybeSingle(),
      client.from("client_sessions").select("session_number,starts_at").eq("user_id", targetId)
    ]);
    if (r[0].error) { body.innerHTML = '<p class="nb-missing">Could not load onboarding answers: ' + escapeHtml(r[0].error.message) + "</p>"; card.style.display = ""; return; }
    body.innerHTML = window.MeridianBrief.build({ onboarding: r[0].data, baselines: r[1].data, sessions: r[2].data || [], profile: profile });
    card.style.display = "";
    document.getElementById("brief-print").onclick = function () {
      var t = document.title; document.title = "Onboarding Call Brief — " + (profile.practice_name || profile.email || "client");
      window.print(); document.title = t;
    };
  }

  function renderProfile() {
    document.getElementById("acct-title").textContent = profile.email || "(no email)";
    document.getElementById("acct-sub").textContent =
      (profile.role === "admin" ? "Administrator account" : "Client account");

    var kv = [
      ["Full name", profile.full_name],
      ["Practice", profile.practice_name],
      ["Client type", profile.client_type ? profile.client_type.toUpperCase() : null],
      ["Status", profile.role === "admin" ? "Admin" : (profile.is_active === false ? "Deactivated" : "Active")]
    ];
    var html = kv.map(function (r) {
      return '<div class="kv"><span class="k">' + r[0] + '</span><span>' + escapeHtml(r[1] || "—") + "</span></div>";
    }).join("");
    document.getElementById("profile-card").innerHTML = html;
  }

  function isDenied(scope) {
    return ents.some(function (e) {
      return e.granted === false && e.revoked_at != null && (e.scope === scope || e.scope === "all");
    });
  }

  function renderAccess() {
    // Admins have no access controls (they see everything by role).
    if (profile.role === "admin") { document.getElementById("access-card").style.display = "none"; return; }
    document.getElementById("access-card").style.display = "";

    var wrap = document.getElementById("access-controls");
    wrap.innerHTML = "";

    // Account-active switch
    var actRow = document.createElement("div");
    actRow.className = "access-row";
    var actLabel = document.createElement("label");
    var actCb = document.createElement("input");
    actCb.type = "checkbox";
    actCb.checked = profile.is_active !== false;
    actCb.addEventListener("change", function () { setAccountActive(actCb); });
    actLabel.appendChild(actCb);
    actLabel.appendChild(document.createTextNode("Account active"));
    actRow.appendChild(actLabel);
    wrap.appendChild(actRow);

    // Per-scope access
    var row = document.createElement("div");
    row.className = "access-row";
    var lead = document.createElement("span");
    lead.className = "muted";
    lead.textContent = "Access to:";
    row.appendChild(lead);

    SCOPES.forEach(function (s) {
      var lbl = document.createElement("label");
      var cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = !isDenied(s.key);
      cb.disabled = profile.is_active === false; // whole account off => scope toggles moot
      cb.addEventListener("change", function () { setScopeAccess(s.key, cb); });
      lbl.appendChild(cb);
      lbl.appendChild(document.createTextNode(" " + s.label));
      row.appendChild(lbl);
    });
    wrap.appendChild(row);
  }

  async function setAccountActive(cb) {
    setStatus("Saving…");
    var res = await client.from("profiles").update({ is_active: cb.checked }).eq("id", targetId);
    if (res.error) { setStatus("Failed: " + res.error.message, "#B4423C"); cb.checked = !cb.checked; return; }
    profile.is_active = cb.checked;
    setStatus((cb.checked ? "Reactivated " : "Deactivated ") + (profile.email || "account") + ".", "#2E7D4F");
    renderProfile();
    renderAccess(); // refresh disabled-states of scope toggles
  }

  async function setScopeAccess(scope, cb) {
    setStatus("Saving…");
    var res;
    if (cb.checked) {
      res = await client.from("entitlements").delete().eq("user_id", targetId).eq("scope", scope);
    } else {
      res = await client.from("entitlements").upsert(
        { user_id: targetId, scope: scope, granted: false, revoked_at: new Date().toISOString(), updated_at: new Date().toISOString() },
        { onConflict: "user_id,scope" }
      );
    }
    if (res.error) { setStatus("Failed: " + res.error.message, "#B4423C"); cb.checked = !cb.checked; return; }
    // keep local ents in sync so a later toggle reads correctly
    ents = ents.filter(function (e) { return e.scope !== scope; });
    if (!cb.checked) ents.push({ user_id: targetId, scope: scope, granted: false, revoked_at: new Date().toISOString() });
    setStatus((cb.checked ? "Granted " : "Revoked ") + scope + " for " + (profile.email || "account") + ".", "#2E7D4F");
  }

  function escapeHtml(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  document.addEventListener("DOMContentLoaded", main);
})();
