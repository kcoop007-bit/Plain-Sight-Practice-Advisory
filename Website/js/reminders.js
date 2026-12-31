// Powers reminders.html. The automatic reminders are loaded at first login (js/auth.js); this page shows them, lets the
// practice change, pause or delete them, and add its own. reminder-dispatch.mjs sends them.
(function () {
  var S = window.MeridianReminders, T = window.MeridianReminderTemplates, DATED = { monthly: 1, quarterly: 3, biannual: 6, yearly: 12 };
  var client, user, held = null, editing = null;
  function $(id) { return document.getElementById(id); }
  function el(t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; }
  function show(id, on) { $(id).style.display = on === false ? "none" : ""; }
  function say(m, bad) { $("rf-status").textContent = m || ""; $("rf-status").style.color = bad ? "#B4423C" : "#2E7D4F"; }
  function btn(label, fn, cls) { var b = el("button", "btn btn-outline-dark btn-sm" + (cls ? " " + cls : ""), label); b.type = "button"; b.addEventListener("click", fn); return b; }

  async function main() {
    client = window.getSupabaseClient && window.getSupabaseClient();
    if (!client) { show("not-configured"); show("loading", false); return; }
    var auth = await window.MeridianAuth.requireLogin("/login.html"); if (!auth.user) return; user = auth.user;
    if (!window.MeridianAccess.canAccessPortal(auth.profile)) return location.replace("/account.html?noaccess=1");
    var failed = await window.MeridianAuth.loadReminders(auth.profile || {}).then(function () { return ""; }, function (e) { return e.message; });
    var head = (await client.rpc("practice_header")).data, owner = !!(head && head[0] && head[0].is_owner), admin = auth.profile.role === "admin";
    if (!owner && !admin) held = ((await client.rpc("homework_status")).data || []).reduce(function (a, x) { a[x.session] = x.held_on; return a; }, {});
    if (owner) $("rem-lead").textContent = "Your office manager's login already gets the automatic reminders. Add any of your own here, and they come to you. All times are Eastern.";
    if (owner || admin) { show("auto-block", false); $("own-title").textContent = "Your reminders"; }

    fill("rf-month", S.MONTHS, 1); fill("rf-weekday", S.DAYS, 0); $("rf-weekday").value = "1";
    for (var d = 1; d <= 31; d++) $("rf-day").appendChild(new Option(d === 31 ? "31, or the last day" : d, d));
    for (var m = 300; m <= 1260; m += 15) { var v = ("0" + Math.floor(m / 60)).slice(-2) + ":" + ("0" + m % 60).slice(-2), h = Math.floor(m / 60); $("rf-time").appendChild(new Option((h % 12 || 12) + ":" + v.slice(3) + (h < 12 ? " AM" : " PM"), v)); }
    reset(); $("rf-email").placeholder = user.email;
    ["rf-frequency", "rf-month", "rf-day", "rf-weekday", "rf-time"].forEach(function (id) { $(id).addEventListener("change", fields); });
    $("rf-weekdays").addEventListener("change", fields);
    $("rem-form").addEventListener("submit", save);
    $("rf-cancel").addEventListener("click", function () { reset(); say(""); });
    $("restore").addEventListener("click", async function () {
      try { var n = await window.MeridianAuth.loadReminders(auth.profile, true); $("restore-status").textContent = n ? n + (n === 1 ? " reminder is back." : " reminders are back.") : "Nothing was missing."; draw(); }
      catch (e) { $("restore-status").textContent = "That didn't work: " + e.message; }
    });
    show("loading", false); show("panel"); if (failed) say("The automatic reminders didn't load: " + failed, true);
    draw();
  }
  function fill(id, names, from) { names.forEach(function (n, i) { $(id).appendChild(new Option(n, i + from)); }); }

  // ---- the form ----
  function days() { return [].map.call(document.querySelectorAll("#rf-weekdays input:checked"), function (c) { return +c.value; }); }
  function schedule() {
    var f = $("rf-frequency").value, dated = !!DATED[f];
    return { frequency: f, byweekday: f === "daily" ? days() : f === "weekly" ? [+$("rf-weekday").value] : null, day_of_month: dated ? +$("rf-day").value : null,
      month_of_year: dated && f !== "monthly" ? +$("rf-month").value : null, time_local: $("rf-time").value };
  }
  function fields() {
    var f = $("rf-frequency").value;
    show("w-days", f === "daily"); show("w-weekday", f === "weekly"); show("w-day", !!DATED[f]); show("w-month", !!DATED[f] && f !== "monthly");
    $("rf-month-label").textContent = f === "yearly" ? "Month" : "First month";
    var s = schedule(); $("rf-says").textContent = f === "daily" && !s.byweekday.length ? "Choose at least one day." : S.describe(s) + ".";
  }
  function put(s) {
    $("rf-frequency").value = s.frequency === "custom" ? "daily" : s.frequency; $("rf-weekday").value = s.frequency === "weekly" ? (s.byweekday || [1])[0] : 1;
    $("rf-day").value = s.day_of_month || 1; $("rf-month").value = s.month_of_year || 1;
    var t = String(s.time_local || "08:00").slice(0, 5); if (![].some.call($("rf-time").options, function (o) { return o.value === t; })) t = "08:00"; $("rf-time").value = t;
    var w = s.byweekday && s.byweekday.length && s.frequency !== "weekly" ? s.byweekday : s.frequency === "daily" || s.frequency === "custom" ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5];
    document.querySelectorAll("#rf-weekdays input").forEach(function (c) { c.checked = w.indexOf(+c.value) !== -1; });
    fields();
  }
  function reset() {
    editing = null; $("rem-form").reset(); put({ frequency: "weekly", byweekday: [1], time_local: "08:00" });
    $("form-title").textContent = "Add your own reminder"; $("rf-save").textContent = "Add reminder"; show("rf-cancel", false);
  }
  function edit(r) {
    editing = r; $("rf-title").value = r.title; $("rf-channel").value = r.channel || "email"; $("rf-email").value = r.target_email || ""; $("rf-notes").value = r.notes || ""; put(r);
    $("form-title").textContent = "Change \u201c" + r.title + "\u201d"; $("rf-save").textContent = "Save changes"; show("rf-cancel"); say("");
    $("form-title").scrollIntoView({ behavior: "smooth", block: "center" });
  }
  async function save(e) {
    e.preventDefault(); var s = schedule(); if (s.frequency === "daily" && !s.byweekday.length) return say("Choose at least one day.", true);
    var row = Object.assign(s, { title: $("rf-title").value.trim(), channel: $("rf-channel").value, target_email: $("rf-email").value.trim() || null, notes: $("rf-notes").value.trim() || null, timezone: "America/New_York", updated_at: new Date().toISOString() });
    if (!row.title) return say("Give it a name.", true);
    var q = editing ? await client.from("reminders").update(row).eq("id", editing.id) : await client.from("reminders").insert([Object.assign(row, { user_id: user.id, category: "custom", active: true })]);
    if (q.error) return say("That didn't save: " + q.error.message, true);
    var was = editing; reset(); say(was ? "Saved." : "Added."); draw();
  }

  // ---- the list ----
  async function change(r, v) { var q = await client.from("reminders").update(Object.assign({ updated_at: new Date().toISOString() }, v)).eq("id", r.id); if (q.error) say("That didn't save: " + q.error.message, true); draw(); }
  function waiting(r) { return r.starts_after && held && !(held[r.starts_after] && held[r.starts_after] < new Date().toLocaleDateString("en-CA", { timeZone: S.TZ })); }
  function card(r) {
    var t = T.find(r.template_key), c = el("div", "card rem-card" + (r.active ? "" : " off")), l = el("div", "rem-main"), b = el("div", "rem-btns"), wait = r.active && waiting(r);
    l.appendChild(el("div", "rem-title", r.title)); l.appendChild(el("div", "rem-when", S.describe(r) + (r.target_email ? ", to " + r.target_email : "")));
    if (!r.active) l.appendChild(el("span", "rem-tag", "Paused"));
    if (wait) l.appendChild(el("span", "rem-tag", "Starts after Session " + r.starts_after + ", where your team learns it"));
    if (t) {
      var d = el("details"), u = el("ul"); d.appendChild(el("summary", "", "What it says")); d.appendChild(el("p", "", t.goal)); t.agenda.forEach(function (a) { u.appendChild(el("li", "", a)); }); d.appendChild(u);
      d.appendChild(el("p", "", "Documents: " + t.docs.join(", ") + ".")); if (r.notes) d.appendChild(el("p", "", "Your note: " + r.notes)); l.appendChild(d);
    } else if (r.notes) l.appendChild(el("div", "rem-when", r.notes));
    if (wait) b.appendChild(btn("Start now", function () { change(r, { starts_after: null }); }));
    b.appendChild(btn("Change", function () { edit(r); })); b.appendChild(btn(r.active ? "Pause" : "Resume", function () { change(r, { active: !r.active }); }));
    var del = btn("Delete", function () { if (del.textContent === "Delete") { del.textContent = "Yes, delete it"; return; } client.from("reminders").delete().eq("id", r.id).then(draw); }, "rem-del"); b.appendChild(del);
    c.appendChild(l); c.appendChild(b); return c;
  }
  async function draw() {
    var r = await client.from("reminders").select("*").eq("user_id", user.id).order("created_at", { ascending: true }), auto = $("auto-list"), letters = $("letter-list"), own = $("own-list");
    [auto, letters, own].forEach(function (x) { x.innerHTML = ""; });
    if (r.error) { own.appendChild(el("p", "", "Your reminders didn't load: " + r.error.message)); return; }
    var order = T.ALL.map(function (t) { return t.key; }), rows = r.data.slice().sort(function (a, b) { return order.indexOf(a.template_key) - order.indexOf(b.template_key); });
    rows.forEach(function (x) { var t = T.find(x.template_key); (t ? (t.category === "marketing" ? letters : auto) : own).appendChild(card(x)); });
    if (!own.children.length) own.appendChild(el("p", "rem-when", "None yet. Add one below."));
    if (!auto.children.length) auto.appendChild(el("p", "rem-when", "You've deleted these. Use the button below to bring them back."));
  }
  document.addEventListener("DOMContentLoaded", main);
})();
