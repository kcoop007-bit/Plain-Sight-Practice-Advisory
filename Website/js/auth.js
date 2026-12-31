// Shared auth helpers used by login.html and resources.html.
window.MeridianAuth = (function () {
  async function getSessionUser() {
    var client = window.getSupabaseClient && window.getSupabaseClient();
    if (!client) return null;
    var { data } = await client.auth.getSession();
    return data && data.session ? data.session.user : null;
  }

  async function getProfile(userId) {
    var client = window.getSupabaseClient();
    var { data, error } = await client
      .from("profiles")
      .select("*")
      .eq("id", userId)
      .single();
    if (error) return null;
    return data;
  }

  async function requireLogin(redirectTo) {
    var client = window.getSupabaseClient && window.getSupabaseClient();
    if (!client) {
      return { configured: false, user: null, profile: null };
    }
    var user = await getSessionUser();
    if (!user) {
      window.location.href = redirectTo || "/login.html";
      return { configured: true, user: null, profile: null };
    }
    var profile = await getProfile(user.id);
    // Not waited for: a page never holds up for it, and the next page tries again if it didn't finish.
    if (profile) loadReminders(profile).catch(function () {});
    return { configured: true, user: user, profile: profile };
  }

  // The automatic reminders, loaded once, at a Silver or Gold practice's first login. The database decides who gets
  // them (an owner's login doesn't) and remembers that it was done. `again` brings back any that were deleted.
  var loading = null;
  function loadReminders(profile, again) {
    if (!again && (profile.role === "admin" || profile.is_active === false || profile.reminders_loaded_at || ["silver", "gold"].indexOf(profile.membership_tier) === -1)) return Promise.resolve(0);
    if (loading && !again) return loading;
    var go = getTemplates().then(function (T) { return window.getSupabaseClient().rpc("load_starter_reminders", { p_rows: T.rows(), p_again: !!again }); })
      .then(function (r) { if (r.error) throw new Error(r.error.message); return r.data; });
    if (!again) loading = go;
    return go;
  }
  function getTemplates() {
    return new Promise(function (ok, no) {
      if (window.MeridianReminderTemplates) return ok(window.MeridianReminderTemplates);
      var s = document.createElement("script"); s.src = "/js/reminder-templates.js";
      s.onload = function () { ok(window.MeridianReminderTemplates); }; s.onerror = function () { no(new Error("The reminder list didn't load.")); };
      document.head.appendChild(s);
    });
  }

  async function login(email, password) {
    var client = window.getSupabaseClient();
    return client.auth.signInWithPassword({ email: email, password: password });
  }

  async function logout() {
    await hardLogout();
    window.location.href = "/login.html";
  }

  // Sign out of EVERYTHING and clear the local token cache.
  //
  // signOut() alone leaves the supabase auth token in localStorage in some
  // browsers, which is what left the client login link "stuck" — the page saw a
  // session that the server had already invalidated and bounced past the form.
  // scope:"global" also kills the refresh token server-side, so other tabs and
  // devices are logged out too, which is what "logged out of everything" means.
  async function hardLogout() {
    var client = window.getSupabaseClient && window.getSupabaseClient();
    if (client) {
      try { await client.auth.signOut({ scope: "global" }); }
      catch (e) { try { await client.auth.signOut(); } catch (e2) { /* offline */ } }
    }
    try {
      Object.keys(window.localStorage)
        .filter(function (k) { return /^sb-.*-auth-token/.test(k) || k.indexOf("supabase.auth") === 0; })
        .forEach(function (k) { window.localStorage.removeItem(k); });
      window.sessionStorage.clear();
    } catch (e) { /* storage may be blocked */ }
  }

  async function isAdmin() {
    var u = await getSessionUser();
    if (!u) return false;
    var p = await getProfile(u.id);
    return !!(p && p.role === "admin");
  }

  return { getSessionUser: getSessionUser, getProfile: getProfile, requireLogin: requireLogin, loadReminders: loadReminders,
           login: login, logout: logout, hardLogout: hardLogout, isAdmin: isAdmin };
})();
