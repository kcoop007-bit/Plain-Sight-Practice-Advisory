// Powers create-account.html — where the welcome email lands.
//
// The link carries ?token_hash=…&email=… (made by netlify/lib/welcome-email.mjs).
// Nothing is verified on page load: the one-time token is spent only when the
// client presses "Create account", so an email scanner that pre-opens the link
// cannot use it up. Then: verify → set password → log it → onboarding questions.
(function () {
  // Read the URL before supabase-js can rewrite it.
  var params = new URLSearchParams(window.location.search);
  var tokenHash = params.get("token_hash");
  var linkEmail = params.get("email") || "";
  var hashAtLoad = window.location.hash || "";

  function $(id) { return document.getElementById(id); }
  function show(id) { $(id).style.display = ""; }
  function hide(id) { $(id).style.display = "none"; }
  function say(id, text, kind) {
    var el = $(id); el.textContent = text;
    el.style.color = kind === "err" ? "#B4423C" : kind === "ok" ? "#2E7D4F" : "var(--text-faint)";
  }

  function resend(reason) {
    hide("create-view"); show("resend-view");
    if (reason) $("resend-reason").textContent = reason;
    if (linkEmail) $("rs-email").value = linkEmail;
  }

  document.addEventListener("DOMContentLoaded", function () {
    var client = window.getSupabaseClient && window.getSupabaseClient();
    if (!client) { show("not-configured"); return; }

    var verified = false;   // token spent and session established

    if (/error_code=/.test(hashAtLoad)) {
      resend("That link has expired or was already used.");
    } else if (tokenHash) {
      show("create-view");
      if (linkEmail) { $("ca-email").value = linkEmail; $("ca-email").readOnly = true; }
      $("ca-pw").focus();
    } else {
      resend();
    }

    $("create-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      var pw = $("ca-pw").value, confirm = $("ca-confirm").value;
      if (pw.length < 8) return say("create-status", "Use at least 8 characters.", "err");
      if (pw !== confirm) return say("create-status", "Passwords don't match.", "err");
      $("ca-submit").disabled = true;
      say("create-status", "Creating your account…");

      if (!verified) {
        var v = await client.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
        if (v.error || !v.data || !v.data.session) {
          $("ca-submit").disabled = false;
          return resend("That link has expired or was already used.");
        }
        verified = true;
      }

      var u = await client.auth.updateUser({ password: pw });
      if (u.error) {
        $("ca-submit").disabled = false;
        return say("create-status", u.error.message, "err");
      }

      // Log the account creation (profiles.account_created_at, schema v10).
      // Never blocks the client: a failure here is logged, not shown.
      try {
        var r = await client.rpc("mark_account_created");
        if (r.error) console.warn("mark_account_created:", r.error.message);
      } catch (err) { console.warn("mark_account_created:", err); }

      say("create-status", "Account created. Taking you to a few questions about your practice…", "ok");
      var own = null;
      try { own = (await client.from("practice_owners").select("practice_id").maybeSingle()).data; } catch (err) { /* not an owner */ }
      if (own) say("create-status", "Account created. Opening your practice…", "ok");
      setTimeout(function () { window.location.replace(own ? "/sessions.html" : "/onboarding.html"); }, 900);
    });

    $("resend-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      say("resend-status", "Sending…");
      try {
        var res = await fetch("/.netlify/functions/resend-welcome", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: $("rs-email").value.trim() })
        });
        var data = await res.json().catch(function () { return {}; });
        if (!res.ok) return say("resend-status", data.error || "Something went wrong. Please try again.", "err");
        say("resend-status", data.message + " It may take a minute to arrive.", "ok");
      } catch (err) {
        say("resend-status", "Something went wrong. Please try again.", "err");
      }
    });
  });
})();
