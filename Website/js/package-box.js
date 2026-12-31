// The "Package" box in Accounts: what someone has, what moving would give or take away, and the button that does it.
// Used for a practice with a login and for an order that has none. Administrators only; the server checks that itself.
window.PlainSightPackageBox = (function () {
  var P = window.PlainSightPackages, K = P.PACKAGES;
  function el(t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; }
  function day(d) { return new Date(d).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric" }); }
  function list(title, items) { var d = el("div", "pk-col"); d.appendChild(el("h5", "", title)); var u = el("ul"); items.forEach(function (x) { u.appendChild(el("li", "", x)); }); d.appendChild(u); return d; }
  // Gains or losses between two packages, straight from packages.js.
  function difference(from, to) {
    var up = P.rank(to) > P.rank(from), w = el("div", "pk-diff");
    w.appendChild(list(up ? "They gain" : "They give up", up ? P.between(from, to) : P.between(to, from)));
    if (!up) w.appendChild(list("They keep", to === "bronze" ? ["The printed Playbook and documents", "Their saved work, hidden until they come back"] : ["The portal and everything saved in it", "The printed Playbook and documents"]));
    return w;
  }

  // opts: { client, practiceId | order, email, status(msg, color), done(result) }
  function mount(box, opts) {
    var v, order = opts.order;
    async function call(url, body) {
      var s = await opts.client.auth.getSession(), h = { Authorization: "Bearer " + s.data.session.access_token }; if (body) h["Content-Type"] = "application/json";
      var r = await fetch("/.netlify/functions/" + url, { method: body ? "POST" : "GET", headers: h, body: body && JSON.stringify(body) }), d = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error(d.error || "Something went wrong. Please try again."); return d;
    }
    async function load() {
      box.textContent = ""; box.appendChild(el("h3", "", "Package")); 
      if (order) { v = { tier: order.tier, live: false, fees: {} }; ["silver", "gold"].forEach(function (t) { v.fees[t] = Math.max(0, K[t].fee - P.feeIn(order.tier, order.amount_total)); }); return draw(); }
      box.appendChild(el("p", "muted", "Loading…"));
      try { v = await call("package?practice_id=" + opts.practiceId); draw(); } catch (e) { box.lastChild.textContent = e.message; }
    }
    // Every button asks once more, in words, before it does anything.
    function act(where, label, ask, run, ok, quiet, stay) {
      var b = el("button", "btn btn-sm " + (quiet ? "btn-outline-dark" : "btn-primary"), label); b.type = "button";
      b.onclick = function () {
        var c = el("div", "pk-ask"), y = el("button", "btn btn-primary btn-sm", "Yes, do it"), n = el("button", "btn btn-outline-dark btn-sm", "Cancel"); y.type = n.type = "button";
        c.appendChild(el("p", "", ask)); c.appendChild(y); c.appendChild(n); b.replaceWith(c); y.focus();
        n.onclick = function () { c.replaceWith(b); };
        y.onclick = async function () {
          y.disabled = n.disabled = true; opts.status("Working…");
          try { var d = await run(); opts.status(typeof ok === "function" ? ok(d) : ok, "#2E7D4F"); if (opts.done && !stay) opts.done(d); else load(); }
          catch (e) { opts.status(e.message, "#B4423C"); c.replaceWith(b); }
        };
      };
      where.appendChild(b);
    }
    function pkg(body) { if (order) body.order_id = order.id; else body.practice_id = opts.practiceId; return call("package", body); }

    function draw() {
      box.textContent = ""; box.appendChild(el("h3", "", "Package"));
      var now = el("p", "pk-now"); now.appendChild(el("strong", "", K[v.tier].label)); now.appendChild(document.createTextNode(" · " + (v.live ? P.money(v.monthly) + " a month, " + (v.next && (v.next.tier === "bronze" || v.next.tier === v.tier) ? "paid until " : "next charge ") + day(v.paid_until) : order ? "no portal login" : "no monthly charge"))); box.appendChild(now);
      if (v.late_payment) box.appendChild(el("p", "pk-red", "The last monthly payment failed. Stripe will try the card again."));
      if (v.ended) box.appendChild(el("p", "pk-red", "The monthly charge ended without a planned change. Their access is still open."));
      if (opts.reminder) {
        var R = el("div", "pk-plan"); R.appendChild(el("p", "", opts.reminder.text));
        act(R, "I've called them", "Mark this call as done?", async function () { await call("package", { action: "reminder_done", kind: opts.reminder.kind, id: opts.reminder.id }); opts.reminder = null; }, "Marked as done.", true, true); box.appendChild(R);
      }
      (v.requests || []).forEach(function (r) {
        var q = el("div", "pk-plan"); q.appendChild(el("p", "", r.by + " asked on " + day(r.on) + (r.want === "stop" ? " to stop their membership. The request counts from that date." : r.want === "talk" ? " to talk about their membership." : " to talk about moving to " + K[r.want].label + ".")));
        if (r.note) q.appendChild(el("p", "", "“" + r.note + "”"));
        var to = r.want === "stop" ? "bronze" : r.want, down = r.want !== "talk" && P.rank(to) < P.rank(v.tier);
        if (r.approved) q.appendChild(el("p", "pk-red", "Approved. They were charged on " + day(r.charged_after) + ", after they asked. Refund " + (r.want === "stop" ? "that charge" : "the difference") + " in Stripe."));
        else if (r.charged_after) q.appendChild(el("p", "pk-red", "They were charged again on " + day(r.charged_after) + ", after they asked. Approving makes the change now, and that charge needs refunding in Stripe."));
        else if (down && v.live && !v.next) q.appendChild(el("p", "pk-red", "Approve it before " + day(v.paid_until) + ", or they'll be charged again."));
        if (down && !r.approved && !v.next) {
          var what = r.want === "stop" ? "end their " + K[v.tier].label + " membership" : "move them to " + K[to].label;
          q.appendChild(el("p", "", v.live && !r.charged_after ? "If you approve, they keep " + K[v.tier].label + " until " + day(r.ends) + ", the end of the month they've paid for." : v.live ? "Their paid month ended on " + day(r.ends) + "." : "They have no monthly charge, so approving makes the change right away."));
          if (v.live && !v.standard) q.appendChild(el("p", "", "Their monthly amount was set by hand" + (r.want === "stop" ? "." : ", so change it in Stripe yourself.")));
          act(q, r.want === "stop" ? "Approve the request to stop" : "Approve the move to " + K[to].label, (v.live && !r.charged_after ? "On " + day(r.ends) + ", " : "Now, ") + what + " and email " + opts.email + " to confirm it?", function () { return pkg({ action: "approve", id: r.id }); },
            function (d) { return d.refund_from ? "Done. Now refund the charge in Stripe." : d.on ? "Approved. It takes effect on " + day(d.on) + "." : "Done."; }, false, true);
        }
        act(q, r.approved ? "I've refunded it" : "Mark as handled", r.approved ? "Is the refund done in Stripe?" : "Have you finished with this request?", function () { return pkg({ action: "request_done", id: r.id }); }, "Marked as handled.", true); box.appendChild(q);
      });
      if (v.next) {
        var n = el("div", "pk-plan"); n.appendChild(el("p", "", v.next.tier === v.tier ? "The monthly charge stops on " + day(v.next.on) + ". They stay on " + K[v.tier].label + "." : "Moves to " + K[v.next.tier].label + " on " + day(v.next.on) + "."));
        act(n, "Undo this change", "Keep them on " + K[v.tier].label + " at " + P.money(v.next.tier === "bronze" || v.next.tier === v.tier ? v.monthly : K[v.tier].monthly) + " a month?" + (v.next.tier === v.tier ? "" : " They'll get an email saying so."), function () { return pkg({ action: "undo" }); }, "Undone. Nothing changes.", true); box.appendChild(n);
      }
      if (v.late && v.late.length) {
        var L = el("div", "pk-plan"); L.appendChild(el("p", "", v.late.length === 1 ? "1 booked appointment falls after Gold ends:" : v.late.length + " booked appointments fall after Gold ends:"));
        var u = el("ul"); v.late.forEach(function (s) { u.appendChild(el("li", "", day(s.starts_at) + ": " + s.title)); }); L.appendChild(u);
        act(L, "Cancel these appointments", "Take " + (v.late.length === 1 ? "this appointment" : "these " + v.late.length + " appointments") + " off your calendar and their account? This can't be undone.", function () { return pkg({ action: "cancel_sessions" }); }, "Appointments cancelled.", true); box.appendChild(L);
      }
      if (v.next) return;

      var f = el("div", "pk-move"), l = el("label", "", "Change to "), sel = el("select"), out = el("div"); sel.appendChild(new Option("Choose a package", ""));
      P.ORDER.forEach(function (t) { if (t !== v.tier && !(order && t === "bronze")) sel.appendChild(new Option(K[t].label, t)); });
      l.appendChild(sel); f.appendChild(l); f.appendChild(out); box.appendChild(f);
      sel.onchange = function () { out.textContent = ""; if (sel.value) choice(out, sel.value); };
      if (order || v.tier === "bronze") return;
      var m = el("div", "pk-month");
      if (v.live) act(m, "Stop the monthly charge, keep " + K[v.tier].label, "The " + P.money(v.monthly) + " charge ends on " + day(v.paid_until) + " and they stay on " + K[v.tier].label + ". They won't get an email.", function () { return pkg({ action: "stop" }); }, "The monthly charge will stop.", true);
      else act(m, "Start the monthly charge", "Email " + opts.email + " a page to start paying " + P.money(K[v.tier].monthly) + " a month for " + K[v.tier].label + (K[v.tier].extra ? ", " + K[v.tier].extra : "") + "?", function () { return pkg({ action: "send", to: v.tier }); }, sent, true);
      box.appendChild(m);
    }
    function sent(d) { return "Payment page sent to " + d.email + ". It works for 14 days."; }

    function choice(out, to) {
      var up = P.rank(to) > P.rank(v.tier), a = K[v.tier], b = K[to], fee = v.fees[to] || 0;
      out.appendChild(difference(v.tier, to));
      if (up) {
        out.appendChild(el("p", "pk-cost", (fee ? P.money(fee) + " onboarding + " + P.money(b.monthly) + " first month = " + P.money(fee + b.monthly) + " today, then " : "") + P.money(b.monthly) + " a month" + (b.extra ? ", " + b.extra : "") + "." + (v.live ? " Their " + P.money(v.monthly) + " charge stops, and its unused days come off the next bill." : "")));
        act(out, "Email them a payment page", "Send " + opts.email + " a page to pay for " + b.label + "? Nothing changes until they pay.", function () { return pkg({ action: "send", to: to }); }, sent);
        act(out, "Open " + b.label + " without a payment", order ? "This opens the " + b.label + " portal for " + opts.email + " and emails them a link to choose a password." : "They move to " + b.label + " now. " + (v.live ? "Their " + P.money(v.monthly) + " monthly charge stays as it is." : "No charge is started.") + " They won't get an email.",
          function () { return order ? call("add-login", { order_id: order.id, tier: to }) : pkg({ action: "move", to: to }); }, "Done. They're on " + b.label + ".", true);
      } else if (v.standard) {
        out.appendChild(el("p", "pk-cost", to === "bronze" ? "The " + P.money(v.monthly) + " charge stops. The portal stays open until " + day(v.paid_until) + "." : "From " + day(v.paid_until) + " they pay " + P.money(b.monthly) + " a month instead of " + P.money(v.monthly) + ". They stay on " + a.label + " until then."));
        act(out, "Change when the paid month ends", "Move them to " + b.label + " on " + day(v.paid_until) + " and email " + opts.email + " to confirm it?", function () { return pkg({ action: "down", to: to }); }, "Planned for " + day(v.paid_until) + ".");
      } else {
        out.appendChild(el("p", "pk-cost", v.live && to === "bronze" ? "Stop the monthly charge first. Once it has ended, you can move them to Bronze here." : v.live ? "Their " + P.money(v.monthly) + " monthly charge stays as it is." : "They have no monthly charge, so this happens right away."));
        if (!(v.live && to === "bronze")) act(out, "Change it now", "Move them to " + b.label + " now? They won't get an email.", function () { return pkg({ action: "move", to: to }); }, "Done. They're on " + b.label + ".");
      }
    }
    load();
  }
  return { mount: mount };
})();
