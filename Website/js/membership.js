// The practice's membership page: its package, what each level includes, and a button to ask for a change.
// Nothing here changes a package, and no prices are shown. Only an administrator makes the change, in Accounts.
(function () {
  var P = window.PlainSightPackages, K = P.PACKAGES, client, now, paid;
  function $(id) { return document.getElementById(id); }
  function el(t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; }
  function day(d) { return new Date(d).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "long", day: "numeric", year: "numeric" }); }
  async function call(body) {
    var s = await client.auth.getSession(), h = { Authorization: "Bearer " + s.data.session.access_token }; if (body) h["Content-Type"] = "application/json";
    var r = await fetch("/.netlify/functions/package", { method: body ? "POST" : "GET", headers: h, body: body && JSON.stringify(body) }), d = await r.json().catch(function () { return {}; });
    if (!r.ok) throw new Error(d.error || "Something went wrong. Please try again."); return d;
  }
  async function start() {
    client = window.getSupabaseClient && window.getSupabaseClient();
    if (!client) { $("loading").style.display = "none"; $("not-configured").style.display = ""; return; }
    var auth = await window.MeridianAuth.requireLogin("/login.html"); if (!auth.user) return;
    if (auth.profile && auth.profile.role === "admin") return location.replace("/admin.html");
    $("loading").style.display = "none"; $("panel").style.display = "";
    try { draw(await call()); } catch (e) { $("mb-now").appendChild(el("p", "mb-err", e.message)); }
  }
  // What someone keeps when they ask to stop or move down.
  function keep(until) { return "You keep your " + K[now].label + " access through " + (until ? day(until) + ", the end of the month you've already paid for." : "the end of the month you've already paid for."); }
  function down(want) { return want === "stop" || (want !== "talk" && P.rank(want) < P.rank(now)); }
  function requestText(r) {
    return r.want === "stop" ? "You asked us on " + day(r.on) + " to stop your membership. That date counts, even if we haven't spoken yet. " + keep(r.until) + " We'll email you to confirm it."
      : "You asked us on " + day(r.on) + " to talk about " + (r.want === "talk" ? "your membership" : "moving to " + K[r.want].label) + ". " + (down(r.want) ? keep(r.until) + " We'll be in touch to confirm it." : "We'll be in touch.");
  }
  function draw(v) {
    var box = $("mb-now"), c = el("div", "card mb"), all = $("mb-all"); box.textContent = all.textContent = ""; now = v.tier; paid = v.paid_until;
    c.appendChild(el("h2", "", "You are a " + K[now].label + " member"));
    if (v.next) c.appendChild(el("p", "mb-note", v.next.tier === "bronze" ? "Your membership ends on " + day(v.next.on) + ". You keep your access until then." : "You keep your " + K[now].label + " access until " + day(v.next.on) + ". You move to " + K[v.next.tier].label + " then."));
    v.requests.forEach(function (r) { c.appendChild(el("p", "mb-note", requestText(r))); });
    var b = el("button", "btn btn-primary", "Talk about a change to my membership"); b.type = "button"; b.style.marginTop = "14px"; b.onclick = function () { b.replaceWith(form(b)); }; c.appendChild(b); box.appendChild(c);
    P.ORDER.forEach(function (t, i) {
      var d = el("div", "card mb" + (t === now ? " now" : "")), u = el("ul"); if (t === now) d.appendChild(el("span", "mb-tag", "Your level"));
      d.appendChild(el("h2", "", K[t].label)); if (i) d.appendChild(el("p", "", "Everything in " + K[P.ORDER[i - 1]].label + ", plus:"));
      P.lines(t).forEach(function (x) { u.appendChild(el("li", "", x)); }); d.appendChild(u); if (K[t].without) d.appendChild(el("p", "", K[t].without)); all.appendChild(d);
    });
  }
  function form(b) {
    var f = el("form", "mb-form"), s = el("fieldset"), err = el("p", "mb-err"), l = el("label", "", "Anything we should know?"), n = el("textarea"); s.appendChild(el("legend", "", "What would you like to do?"));
    P.ORDER.filter(function (t) { return t !== now && t !== "bronze"; }).map(function (t) { return [t, "Talk about moving to " + K[t].label]; }).concat(now === "bronze" ? [] : [["stop", "Stop my membership"]], [["talk", "Something else"]]).forEach(function (o) {
      var w = el("label", "opt"), i = el("input"); i.type = "radio"; i.name = "want"; i.value = o[0]; i.required = true; w.appendChild(i); w.appendChild(el("span", "", o[1])); s.appendChild(w);
    });
    var hint = el("p", "", ""), go = el("button", "btn btn-primary", "Send"), no = el("button", "btn btn-outline-dark", "Cancel"); n.rows = 3; n.maxLength = 1000; no.type = "button"; err.setAttribute("role", "alert"); l.appendChild(n);
    s.onchange = function () { hint.textContent = down(f.want.value) ? keep(paid) + (f.want.value === "stop" ? " Your membership ends then." : " You move to " + K[f.want.value].label + " then.") + " Your request counts from today. We may call to see if we can help, but you don't have to talk with us first." : "We'll get in touch. Nothing changes until we've talked."; n.required = f.want.value === "talk"; };
    [s, l, hint, go, no, err].forEach(function (x) { f.appendChild(x); }); no.onclick = function () { f.replaceWith(b); };
    f.onsubmit = async function (e) { e.preventDefault(); go.disabled = true; err.textContent = ""; try { await call({ action: "ask", want: f.want.value, note: n.value }); draw(await call()); } catch (x) { err.textContent = x.message; go.disabled = false; } };
    return f;
  }
  document.addEventListener("DOMContentLoaded", start);
})();
