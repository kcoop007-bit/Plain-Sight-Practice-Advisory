// Powers sessions.html (manager and owner) and homework.html (Kevin). Needs schema v14.
// Everything shown comes from homework_status() / homework_overview(), so the pages,
// the reminder email and the alert can never disagree about what is late.
(function () {
  var S = window.PLAIN_SIGHT_SESSIONS = [
    { t: "The Biology, and How We Say It", q: "On what date did the last team member pass the Competency Check?", f: ["on_date"], s: function (e) { return "Last person passed on " + day(e.on_date); } },
    { t: "Purpose, Offer & Your Numbers", q: "What is your annual vision, in one sentence?", f: ["words"], s: function (e) { return e.words; } },
    { t: "Finding the Patients You Already Have", q: "How many letters did you mail, and on what date?", f: ["n1", "on_date"], l: ["Letters mailed", "Date mailed"], s: function (e) { return n(e.n1, "letter") + " mailed on " + day(e.on_date); } },
    { t: "The Consult: Knowing & Presenting", q: "How many consults have you held since the session, and how many left with a next step booked?", f: ["n1", "n2"], l: ["Consults held", "Left with a next step booked"], s: function (e) { return n(e.n1, "consult") + ", " + e.n2 + " with a next step booked"; } },
    { t: "Scheduling, Coding & the Money", q: "Of your last ten surgical claims, how many were denied?", f: ["n1"], max: 10, s: function (e) { return e.n1 + " of the last ten claims denied"; } },
    { t: "Case Selection & Treatment Planning", q: "On what date did you finish Worksheet 6-B, Our Case-Selection Screen?", f: ["on_date"], s: function (e) { return "Worksheet 6-B finished on " + day(e.on_date); } },
    { t: "Surgery Day: Kit, Guide & Protocol", q: "On what date did you audit the surgical kit, and how many items were missing?", f: ["on_date", "n1"], l: ["Date of the audit", "Items missing"], s: function (e) { return "Kit audited on " + day(e.on_date) + ", " + n(e.n1, "item") + " missing"; } },
    { t: "Restorations & Labs", q: "On what date did you send the Restorative Standards sheet to your lab?", f: ["on_date"], s: function (e) { return "Sent to the lab on " + day(e.on_date); } },
    { t: "Keeping It: Peri-Implantitis & Full-Arch", q: "Of the five implants you charted, how many had a baseline on record?", f: ["n1"], max: 5, s: function (e) { return e.n1 + " of five had a baseline"; } }
  ];
  function n(v, w) { return v + " " + w + (v === 1 ? "" : "s"); }
  function day(d) { return d ? new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: new Date(d + "T12:00:00").getFullYear() === new Date().getFullYear() ? undefined : "numeric" }) : ""; }
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) { var x = document.createElement(tag); if (cls) x.className = cls; if (text != null) x.textContent = text; return x; }
  function show(id, on) { if ($(id)) $(id).style.display = on === false ? "none" : ""; }

  // Returns the row to save, or a plain sentence saying what is wrong.
  function check(i, v) {
    var d = S[i], row = { on_date: null, n1: null, n2: null, words: null };
    for (var k = 0; k < d.f.length; k++) {
      var f = d.f[k], x = String(v[f] == null ? "" : v[f]).trim();
      if (f === "on_date") { if (!/^\d{4}-\d\d-\d\d$/.test(x)) return "Choose a date."; if (v.today && x > v.today) return "That date hasn't happened yet."; row.on_date = x; }
      else if (f === "words") { if (x.length < 10) return "Write your vision in one full sentence."; row.words = x.slice(0, 300); }
      else { if (!/^\d{1,5}$/.test(x)) return "Enter a whole number."; if (d.max && +x > d.max) return "That can't be more than " + d.max + "."; row[f] = +x; }
    }
    if (row.n2 != null && row.n2 > row.n1) return "The second number can't be larger than the first.";
    return row;
  }
  window.PlainSightHomework = { check: check, day: day };

  var client, me, head, rows = [], viewing = null, readOnly = false;
  function tag(r) {
    var m = { done: ["Done", "ok"], not_done: ["Not done yet", "wait"], due: ["Due " + day(r.due_on), "wait"], missed: ["Missed", "late"], upcoming: ["Taught in Session " + r.session, "wait"] }[r.status];
    return el("span", "hw-tag " + m[1], m[0]);
  }
  function entry(r) { return r.status === "done" ? S[r.session - 1].s(r) : r.status === "not_done" ? "Not done yet: “" + r.not_done_reason + "”" : ""; }

  async function start() {
    client = window.getSupabaseClient && window.getSupabaseClient();
    if (!client) { show("loading", false); show("not-configured"); return; }
    var auth = await window.MeridianAuth.requireLogin("/login.html"); if (!auth.user) return; me = auth;
    var admin = auth.profile && auth.profile.role === "admin";
    if ($("hw-overview")) { show("loading", false); if (!admin) return show("denied"); show("panel"); return overview(); }
    viewing = new URLSearchParams(location.search).get("user");
    if (admin && !viewing) return location.replace("/homework.html");
    if (!admin) viewing = null;
    if (!admin && !window.MeridianAccess.canAccessPortal(auth.profile)) return location.replace("/account.html?noaccess=1");
    if (admin) {
      var p = await client.from("profiles").select("practice_name,email,membership_tier,baselines_completed_at").eq("id", viewing).maybeSingle();
      head = { practice_name: (p.data || {}).practice_name || (p.data || {}).email, tier: (p.data || {}).membership_tier, is_owner: true, baselines_in: !!(p.data || {}).baselines_completed_at };
    } else {
      var h = await client.rpc("practice_header"); head = h.data && h.data[0];
      if (h.error || !head) return fail(h.error ? h.error.message : "This account isn't linked to a practice.");
      if (!head.is_owner) { var ob = await client.from("onboarding_responses").select("user_id").eq("user_id", auth.user.id).maybeSingle(); if (!ob.error && !ob.data) return location.replace("/onboarding.html"); }
    }
    if (!admin && !head.is_owner) {   // the onboarding call, until it is booked
      var call = await client.from("client_sessions").select("id").eq("user_id", auth.user.id).limit(1);
      if (!call.error && !(call.data || []).length && $("hw-call")) show("hw-call");
    }
    readOnly = head.is_owner; show("loading", false); show("panel"); await load();
  }
  function fail(m) { show("loading", false); show("panel"); $("hw-status").textContent = "Something went wrong: " + m; }
  async function load() {
    var r = await client.rpc("homework_status", viewing ? { p_practice: viewing } : {});
    if (r.error) return fail(r.error.message);
    rows = r.data; draw();
  }
  function draw() {
    $("hw-title").textContent = readOnly ? (viewing ? head.practice_name || "This practice" : "How your team is doing") : "Your nine sessions";
    $("hw-lead").textContent = readOnly ? (viewing ? "What the practice and its owner see." : "You see the same entries your office manager makes. Every session is open for you to read or watch.") : "Everything is open. Read or watch ahead whenever you like.";
    var taught = rows.filter(function (r) { return r.status !== "upcoming"; }), done = taught.filter(function (r) { return r.status === "done"; });
    var box = $("hw-progress"); box.innerHTML = ""; 
    box.appendChild(el("h3", "", taught.length ? done.length + " of " + taught.length + " homework entries in" : "No sessions taught yet"));
    var bar = el("div", "hw-bar"), fill = el("i"); fill.style.width = (taught.length ? 100 * done.length / taught.length : 0) + "%"; bar.appendChild(fill); box.appendChild(bar);
    var next = rows.filter(function (r) { return r.status === "upcoming" && r.held_on; })[0];
    box.appendChild(el("p", "hw-sm", next ? "Next: Session " + next.session + " on " + day(next.held_on) + ". It goes ahead whether or not the homework is in." : "No upcoming session date is set."));
    var g = el("p", "hw-sm", head.baselines_in ? "Goals tracker: open. The baseline numbers are in. " : "Goals tracker: waiting for the baseline numbers. Everything else is open. ");
    if (!head.baselines_in && !readOnly) { var a = el("a", "", "Enter them now"); a.href = "/baselines.html"; g.appendChild(a); } box.appendChild(g);
    var list = $("hw-list"); list.innerHTML = ""; rows.forEach(function (r) { list.appendChild(card(r)); });
  }
  function card(r) {
    var i = r.session - 1, d = S[i], c = el("div", "card hw-card"), top = el("div", "hw-top");
    top.appendChild(el("h3", "", r.session + ". " + d.t)); top.appendChild(tag(r)); c.appendChild(top);
    c.appendChild(el("p", "hw-sm", r.held_on ? (r.status === "upcoming" ? "Session date: " : "Taught ") + day(r.held_on) : "No date set"));
    if (!viewing) { var a = el("a", "hw-link", "Open the materials"); a.href = "/resources.html?session=" + r.session; c.appendChild(a); }
    if (entry(r)) c.appendChild(el("p", "hw-entry", entry(r)));
    if (readOnly) return c;
    if (head.tier !== "gold" && (r.status === "upcoming" || r.status === "due")) c.appendChild(dateForm(r));
    if (r.status === "upcoming") return c;
    if (r.status === "done" || r.status === "not_done") { var b = el("button", "hw-text", r.status === "done" ? "Change" : "Enter it now"); b.type = "button"; b.onclick = function () { b.replaceWith(form(r)); }; c.appendChild(b); }
    else c.appendChild(form(r));
    return c;
  }
  function dateForm(r) {
    var w = el("div", "hw-date"), l = el("label", "", r.held_on ? "Change the session date" : "When will your team do this session?"), x = el("input"), b = el("button", "btn btn-outline-dark btn-sm", "Save date"), m = el("span", "hw-err");
    x.type = "date"; x.id = "sd" + r.session; l.htmlFor = x.id; x.value = r.held_on || ""; b.type = "button";
    b.onclick = async function () { if (!x.value) { m.textContent = "Choose a date."; return; } b.disabled = true;
      var q = await client.from("session_dates").upsert({ user_id: me.user.id, session: r.session, held_on: x.value }, { onConflict: "user_id,session" });
      if (q.error) { m.textContent = q.error.message; b.disabled = false; return; } load(); };
    [l, x, b, m].forEach(function (e) { w.appendChild(e); }); return w;
  }
  function form(r) {
    var i = r.session - 1, d = S[i], w = el("div", "hw-ask"), inputs = {}, msg = el("p", "hw-err");
    w.appendChild(el("p", "hw-q", d.q));
    d.f.forEach(function (f, k) {
      var id = "h" + r.session + f, x = el("input"); x.id = id; x.type = f === "on_date" ? "date" : "text"; if (f[0] === "n") x.inputMode = "numeric"; if (f === "words") x.maxLength = 300; if (r[f] != null) x.value = r[f];
      if (d.l) { var l = el("label", "", d.l[k]); l.htmlFor = id; w.appendChild(l); } else x.setAttribute("aria-label", d.q); inputs[f] = x; w.appendChild(x);
    });
    w.appendChild(el("p", "hw-sm", "Please don't enter patient names."));
    var save = el("button", "btn btn-primary btn-sm", "Save"), no = el("button", "hw-text", "Not done yet"); save.type = no.type = "button";
    async function put(row) { row.user_id = me.user.id; row.session = r.session; row.saved_at = new Date().toISOString(); save.disabled = true;
      var q = await client.from("homework_entries").upsert(row, { onConflict: "user_id,session" });
      if (q.error) { msg.textContent = "Couldn't save: " + q.error.message; save.disabled = false; return; } load(); }
    save.onclick = function () { var v = { today: new Date().toLocaleDateString("en-CA") }; d.f.forEach(function (f) { v[f] = inputs[f].value; }); var row = check(i, v);
      if (typeof row === "string") { msg.textContent = row; return; } row.not_done_reason = null; put(row); };
    no.onclick = function () { no.remove(); var l = el("label", "", "What got in the way?"), a = el("textarea"), b = el("button", "btn btn-outline-dark btn-sm", "Send"); a.rows = 2; a.maxLength = 300; a.id = "why" + r.session; l.htmlFor = a.id; b.type = "button";
      b.onclick = function () { if (a.value.trim().length < 3) { msg.textContent = "Tell us in a few words."; return; } put({ on_date: null, n1: null, n2: null, words: null, not_done_reason: a.value.trim() }); };
      [l, a, b].forEach(function (e) { w.appendChild(e); }); };
    [save, no, msg].forEach(function (e) { w.appendChild(e); }); return w;
  }

  async function overview() {
    var r = await client.rpc("homework_overview"), list = $("hw-overview"); list.innerHTML = "";
    if (r.error) { $("hw-status").textContent = r.error.message; return; }
    function rank(p) { return p.call_open ? 0 : p.last_status === "missed" ? 1 : p.last_status === "not_done" ? 2 : !p.baselines_in ? 3 : 4; }
    r.data.sort(function (a, b) { return rank(a) - rank(b) || b.missed_in_a_row - a.missed_in_a_row || String(a.practice_name || a.email).localeCompare(String(b.practice_name || b.email)); });
    if (!r.data.length) list.appendChild(el("p", "", "No Silver or Gold practices yet."));
    r.data.forEach(function (p) {
      var c = el("div", "card hw-card" + (p.call_open ? " hw-call" : "")), top = el("div", "hw-top"), k = rank(p), missed = p.missed_in_a_row;
      top.appendChild(el("h3", "", p.practice_name || p.email));
      top.appendChild(el("span", "hw-tag " + (missed ? "late" : k === 4 && p.last_session ? "ok" : "wait"), missed > 1 ? missed + " missed in a row" : missed ? "1 missed" : p.last_status === "not_done" ? "Not done yet" : !p.baselines_in ? "No baselines" : p.last_session ? "Up to date" : "Not started")); c.appendChild(top);
      if (p.last_status === "not_done") c.appendChild(el("p", "", "Session " + p.last_session + ": “" + p.last_reason + "”"));
      if (missed && !p.call_open) c.appendChild(el("p", "", missed > 1 ? "You marked this as called." : "The manager gets a reminder. Nothing for you to do yet."));
      if (!p.baselines_in) c.appendChild(el("p", "", "The goals tracker is waiting for their numbers. Everything else is open."));
      if (p.call_open) { c.appendChild(el("p", "hw-q", "Call the owner" + (p.clinician_name ? ", " + p.clinician_name : "") + "."));
        if (p.clinician_cell) { var ph = el("a", "hw-link", p.clinician_cell); ph.href = "tel:" + p.clinician_cell.replace(/[^\d+]/g, ""); c.appendChild(ph); }
        var b = el("button", "btn btn-primary btn-sm", "Mark as called"); b.type = "button"; b.onclick = async function () { b.disabled = true; var q = await client.rpc("homework_mark_called", { p: p.practice_id }); if (q.error) { $("hw-status").textContent = q.error.message; b.disabled = false; } else overview(); }; c.appendChild(b); }
      var a = el("a", "hw-link", "See their entries"); a.href = "/sessions.html?user=" + p.practice_id; c.appendChild(a); list.appendChild(c);
    });
  }
  if ($("hw-list") || $("hw-overview")) document.addEventListener("DOMContentLoaded", start);
})();
