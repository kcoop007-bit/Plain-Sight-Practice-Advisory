// Powers welcome.html — the post-payment confirmation page.
// Confirms the Stripe payment (verify-session) and reassures the client that
// their account is created and a create-account email is on the way. The actual
// account creation + branded email happen server-side in the stripe-webhook
// function the instant payment clears, so this page is just confirmation.
(function () {
  var TIER_LABEL = { bronze: "Bronze", silver: "Silver", gold: "Gold" };

  var ADDRESS = "/.netlify/functions/mailing-address";

  async function main() {
    var sid = new URLSearchParams(window.location.search).get("session_id");
    if (!sid) return fail("This page opens automatically after checkout.");
    try {
      var res = await fetch("/.netlify/functions/verify-session?session_id=" + encodeURIComponent(sid));
      var data = await res.json();
      if (!res.ok || !data.paid || !data.tier) return fail(data && data.error ? data.error : "We couldn't confirm this checkout as paid.");
      document.getElementById("wl-tier").textContent = TIER_LABEL[data.tier] || data.tier;
      if (data.email) document.getElementById("wl-email").textContent = data.email;
      // The books are mailed, so the address comes first. Then the usual next steps.
      var o = {};
      try { var r = await fetch(ADDRESS + "?session_id=" + encodeURIComponent(sid)); if (r.ok) o = await r.json(); } catch (e) { /* the email carries a link back here */ }
      hide("#loading");
      if (o.mailed && !o.has_address && !o.shipped) return askAddress(sid, data.tier);
      nextSteps(data.tier);
      if (o.shipped) saved("Your books have shipped.", false);
      else if (o.has_address) { saved("We have your mailing address.", true); document.getElementById("address-change").onclick = function () { askAddress(sid, data.tier); }; }
    } catch (e) {
      fail("Something went wrong confirming your checkout.");
    }
  }

  function nextSteps(tier) { hide("#address"); show(tier === "bronze" ? "#welcome-bronze" : "#welcome"); window.scrollTo(0, 0); }
  function saved(text, canChange) { document.getElementById("address-note").textContent = text; document.getElementById("address-change").style.display = canChange ? "" : "none"; show("#address-saved"); }

  function askAddress(sid, tier) {
    hide("#welcome"); hide("#welcome-bronze"); hide("#address-saved"); show("#address");
    var form = document.getElementById("address-form"), err = document.getElementById("address-error"), btn = document.getElementById("address-save");
    form.onsubmit = async function (e) {
      e.preventDefault(); err.textContent = ""; btn.disabled = true;
      var body = { session_id: sid };
      ["name", "practice", "line1", "line2", "city", "state", "zip"].forEach(function (k) { body[k] = form.elements[k].value; });
      try {
        var r = await fetch(ADDRESS, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        var d = await r.json();
        if (!r.ok) { err.textContent = d.error || "Please check the address."; btn.disabled = false; return; }
        nextSteps(tier); saved("Mailing address saved.", true);
        document.getElementById("address-change").onclick = function () { askAddress(sid, tier); };
      } catch (x) { err.textContent = "We couldn't save that. Please try again."; }
      btn.disabled = false;
    };
  }

  function fail(msg) { hide("#loading"); show("#error-state"); var m = document.getElementById("error-msg"); if (m && msg) m.textContent = msg + " If you were charged, contact us and we'll get you set up right away."; }
  function show(s) { var e = document.querySelector(s); if (e) e.style.display = ""; }
  function hide(s) { var e = document.querySelector(s); if (e) e.style.display = "none"; }

  document.addEventListener("DOMContentLoaded", main);
})();
