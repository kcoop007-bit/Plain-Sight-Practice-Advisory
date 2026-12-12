// Onboarding Call Brief — admin-only report on account.html?user=<id>.
//
// Summarises a client's onboarding questionnaire (onboarding_responses) and KPI
// baselines (kpi_baselines), then suggests focus points for the pre-Session-1
// onboarding call. Rule-based on purpose: every suggestion shows the client's
// own numbers that triggered it, so nothing is asserted that the answers don't
// support. No industry benchmarks are quoted — the comparisons are the client's
// numbers against each other and against the client's own targets.
//
// It is generated live from the saved answers each time the page opens, so it
// is always current; "Print / Save as PDF" keeps a dated copy.
(function (root) {
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function has(v) { return v !== null && v !== undefined && v !== ""; }
  function num(v) { return has(v) && isFinite(Number(v)) ? Number(v) : null; }
  function money(v) { var n = num(v); return n == null ? null : "$" + Math.round(n).toLocaleString("en-US"); }
  function yn(v) { return v === true ? "Yes" : v === false ? "No" : null; }
  function pct(a, b) { return (num(a) != null && num(b) > 0) ? Math.round(100 * num(a) / num(b)) : null; }

  function row(label, value) {
    return '<tr><th>' + esc(label) + '</th><td>' + (has(value) ? esc(value) : '<span class="nb-missing">not answered</span>') + '</td></tr>';
  }
  function quote(label, value) {
    if (!has(value)) return "";
    return '<div class="nb-quote"><div class="nb-qlabel">' + esc(label) + '</div><div class="nb-qtext">“' + esc(value) + '”</div></div>';
  }

  // ---- focus points ----
  function focusPoints(ob, bl) {
    var out = [];
    function add(priority, title, because, discuss) { out.push({ p: priority, title: title, because: because, discuss: discuss }); }
    ob = ob || {}; bl = bl || null;

    if (!bl) {
      add(1, "Baselines not entered yet",
        "The KPI baseline questionnaire hasn't been completed, so the Goals & KPIs tracker is still locked.",
        "Walk the office manager through the baseline form on the call, or set a date for it. Every later number is measured against these.");
    } else {
      var tr = bl.tracks_funnel_today || {};
      var untracked = [];
      if (!tr.conversations || bl.conversations_last_mo == null) untracked.push("implant conversations");
      if (!tr.consults || bl.consults_last_mo == null) untracked.push("consults");
      if (!tr.accepted || bl.cases_accepted_last_mo == null) untracked.push("cases accepted");
      if (untracked.length) {
        add(1, "Start counting the funnel",
          "The practice doesn't count " + untracked.join(", ") + " today.",
          "Decide who records each one, where (practice management software or the portal), and when it's entered each week. This is the core of the office manager's data-entry role.");
      }

      var acc = pct(bl.cases_accepted_last_mo, bl.consults_last_mo);
      if (acc != null) {
        var tgt = num(bl.target_acceptance_pct);
        if (tgt != null && acc < tgt) {
          add(2, "Close the case-acceptance gap",
            "Last month " + bl.cases_accepted_last_mo + " of " + bl.consults_last_mo + " consults were accepted (" + acc + "%), against their own target of " + tgt + "%.",
            "Ask who presents treatment, how fees and financing are introduced, and what happens after a patient says “I need to think about it”. Session 4 (The Consult) carries most of this.");
        } else if (tgt == null) {
          add(3, "Set an acceptance target",
            "Acceptance last month was " + acc + "% (" + bl.cases_accepted_last_mo + " of " + bl.consults_last_mo + " consults), but no target was given.",
            "Agree a 12-month target acceptance rate so the tracker can show progress.");
        }
      }

      var c2c = pct(bl.consults_last_mo, bl.conversations_last_mo);
      if (c2c != null && num(bl.conversations_last_mo) > 0) {
        add(3, "Conversation-to-consult conversion",
          bl.conversations_last_mo + " implant conversations led to " + bl.consults_last_mo + " consults last month (" + c2c + "%).",
          "Who books the consult, and is it booked before the patient leaves the chair? Fold this into the front-desk script.");
      }

      var cur = num(bl.implants_placed_last_mo), tImp = num(bl.target_implants_per_mo);
      if (cur != null && tImp != null && tImp > cur) {
        add(2, "Growth target: " + cur + " → " + tImp + " implants a month",
          "Their 12-month target is " + tImp + " implants a month; last month they placed " + cur + (cur > 0 ? " (" + (tImp / cur).toFixed(1) + "×)." : "."),
          "Work backwards from the target: how many more consults and accepted cases a month does it take at their current acceptance rate? Set the first-quarter milestone.");
      }

      var ref = num(bl.referred_out_per_mo);
      if (ref != null && ref > 0) {
        add(2, "Cases being referred out",
          "About " + ref + " implant case" + (ref === 1 ? " is" : "s are") + " referred out each month.",
          "Which of these could stay in-house as skills and equipment allow, and which should keep going to a specialist? Session 6 (Case Selection) sets the rules.");
      }

      if (bl.offers_financing === false) {
        add(2, "No patient financing",
          "The practice doesn't offer patient financing.",
          "Discuss adding a financing partner before Session 5 (Money, Coding & Consent) — cost is the most common reason a case stalls.");
      }
      if (bl.implant_revenue_per_mo == null || bl.avg_case_value == null) {
        add(3, "Know the numbers",
          "Implant revenue per month and/or average case value weren't available.",
          "Ask who can pull these from the practice management software. Session 1 (Purpose, Offer & Your Numbers) starts from them.");
      }
    }

    if (ob.has_treatment_coordinator === false) {
      add(2, "No treatment coordinator",
        "The practice has no treatment coordinator today.",
        "Agree who will own patient follow-up between consult and acceptance, even part-time.");
    }
    if (ob.has_office_manager === false || (!has(ob.office_manager_email) && !has(ob.office_manager_name))) {
      add(1, "Confirm who owns data entry",
        ob.has_office_manager === false ? "The practice said it has no office manager." : "No office manager contact was given.",
        "Name the person responsible for weekly data entry and portal updates, and make sure they have a login.");
    }
    if (ob.refers_implants_out === true && !(bl && num(bl.referred_out_per_mo) > 0)) {
      add(3, "Referral pattern",
        "The practice refers implant cases out" + (has(ob.referral_partners) ? " (to " + ob.referral_partners + ")" : "") + ".",
        "Clarify which cases go out today and keep the referral relationships healthy as more stays in-house.");
    }
    var t = ob.technology || {};
    var missingTech = [];
    if (!t.cbct) missingTech.push("CBCT");
    if (!t.scanner) missingTech.push("intraoral scanner");
    if (!t.guided) missingTech.push("guided surgery");
    if (missingTech.length) {
      add(3, "Equipment gaps",
        "Not in the practice today: " + missingTech.join(", ") + ".",
        "Note which sessions assume this equipment (Session 7 Surgery Day and Session 8 Digital Workflow) and whether to access it through a partner or plan a purchase.");
    }
    if (Array.isArray(ob.team_access) && ob.team_access.length) {
      add(3, "Portal logins for the team",
        ob.team_access.length + " team member" + (ob.team_access.length === 1 ? "" : "s") + " listed for portal access.",
        "Confirm each login works before the call ends, so the portal walkthrough can be hands-on.");
    }
    out.sort(function (a, b) { return a.p - b.p; });
    return out;
  }

  function build(opts) {
    var ob = opts.onboarding || null, bl = opts.baselines || null, sessions = opts.sessions || [], profile = opts.profile || {};
    if (!ob) return '<p class="nb-missing">This client hasn\'t completed the onboarding questionnaire yet, so there is nothing to summarise.</p>';
    var practice = ob.practice_name || profile.practice_name || profile.email || "This practice";
    var call = sessions.filter(function (s) { return s.session_number === 0; })[0];
    var callWhen = call ? new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(call.starts_at)) + " ET" : "not booked yet";
    var tech = ob.technology || {};
    var techList = [tech.cbct && "CBCT", tech.scanner && "intraoral scanner", tech.guided && "guided surgery", tech.mill && "in-office mill"].filter(Boolean).join(", ") || "none listed";
    var acc = bl ? pct(bl.cases_accepted_last_mo, bl.consults_last_mo) : null;
    var fp = focusPoints(ob, bl);

    var h = '';
    h += '<div class="nb-head"><div><div class="nb-eyebrow">Onboarding Call Brief</div><h2 class="nb-title">' + esc(practice) + '</h2>' +
         '<div class="nb-meta">Onboarding call: ' + esc(callWhen) + ' · Generated ' + esc(new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })) + '</div></div></div>';

    // Focus first — it's what the call is for.
    h += '<h3 class="nb-h">Suggested focus for the call</h3>';
    if (!fp.length) h += '<p>No gaps stood out in the answers. Use the call to confirm targets and walk the portal.</p>';
    h += '<ol class="nb-focus">' + fp.map(function (f) {
      return '<li><div class="nb-ftitle">' + esc(f.title) + (f.p === 1 ? ' <span class="nb-pri">priority</span>' : '') + '</div>' +
        '<div class="nb-because"><strong>Why:</strong> ' + esc(f.because) + '</div>' +
        '<div class="nb-discuss"><strong>Discuss:</strong> ' + esc(f.discuss) + '</div></li>';
    }).join("") + '</ol>';

    h += '<h3 class="nb-h">Suggested 60-minute agenda</h3><ol class="nb-agenda">' +
      '<li><strong>0–10 min · Introductions and goals.</strong> Owner and office manager; read back their one-year vision and 90-day win (below).</li>' +
      '<li><strong>10–25 min · How implementation will run.</strong> The nine sessions, the 30-minute check-in that opens Sessions 2–9, and the between-session homework.</li>' +
      '<li><strong>25–40 min · Office manager role and data entry.</strong> Who records what, where, and when each week — start with the first focus point above.</li>' +
      '<li><strong>40–55 min · Portal and resources walkthrough.</strong> Logins, Goals & KPIs, reminders, and where each session\'s documents live.</li>' +
      '<li><strong>55–60 min · Next steps.</strong> Confirm Session 1 date and anything to prepare.</li></ol>';

    h += '<h3 class="nb-h">In their own words</h3>';
    h += quote("One-year vision", bl && bl.hard_vision) + quote("What would make the next 90 days a win", bl && bl.win_in_90_days) +
         quote("Biggest blocker right now", bl && bl.biggest_blocker) + quote("Goals", ob.goals) + quote("Bottlenecks", ob.bottlenecks) +
         quote("Success in six months looks like", ob.success_in_6_months) + quote("Systems tried before", ob.prior_systems);

    h += '<h3 class="nb-h">The practice</h3><table class="nb-table">' +
      row("Practice type", ob.practice_type === "gp" ? "General dentistry" : ob.practice_type === "specialist" ? "Specialist" + (ob.specialty ? " — " + ob.specialty : "") : null) +
      row("Address", ob.office_address) + row("Phone", ob.office_phone) + row("Website", ob.website_url) +
      row("Practice software", ob.pms_software) + row("Doctors", ob.num_doctors) + row("Doctors placing implants", ob.num_implant_placers) +
      row("Active patients", num(ob.active_patient_count) != null ? Number(ob.active_patient_count).toLocaleString("en-US") : null) +
      row("Operatories", ob.operatories) + row("Days open per week", ob.days_open_per_week) +
      row("Treatment coordinator", yn(ob.has_treatment_coordinator)) + row("Technology", techList) +
      row("Refers implants out", yn(ob.refers_implants_out)) + row("Referral partners", ob.referral_partners) +
      row("Staff structure", ob.staff_structure && ob.staff_structure.summary) + '</table>';

    h += '<h3 class="nb-h">Who to expect on the call</h3><table class="nb-table">' +
      row("Clinician / owner", [ob.clinician_name, ob.clinician_email, ob.clinician_cell].filter(has).join(" · ")) +
      row("Office manager", [ob.office_manager_name, ob.office_manager_email, ob.office_manager_cell].filter(has).join(" · ")) +
      row("Preferred meeting times", ob.preferred_meeting_windows) + row("Time zone", ob.time_zone) +
      row("Team needing logins", Array.isArray(ob.team_access) ? ob.team_access.map(function (x) { return [x.name, x.email].filter(has).join(" "); }).join("; ") : null) + '</table>';

    h += '<h3 class="nb-h">Baselines</h3>';
    if (!bl) h += '<p class="nb-missing">Not entered yet.</p>';
    else h += '<table class="nb-table">' +
      row("Implants placed, last 12 months", bl.implants_placed_12mo) + row("Implants placed, last month", bl.implants_placed_last_mo) +
      row("Full-arch cases, last 12 months", bl.full_arch_cases_12mo) + row("Implant cases referred out, per month", bl.referred_out_per_mo) +
      row("Implant conversations, last month", bl.conversations_last_mo) + row("Consults held, last month", bl.consults_last_mo) +
      row("Cases accepted, last month", bl.cases_accepted_last_mo) + row("Acceptance rate (calculated)", acc != null ? acc + "%" : null) +
      row("Single implant fee", has(bl.fee_single_low) || has(bl.fee_single_high) ? [money(bl.fee_single_low), money(bl.fee_single_high)].filter(Boolean).join(" – ") : null) +
      row("Full arch fee (per arch)", has(bl.fee_arch_low) || has(bl.fee_arch_high) ? [money(bl.fee_arch_low), money(bl.fee_arch_high)].filter(Boolean).join(" – ") : null) +
      row("Implant revenue per month", money(bl.implant_revenue_per_mo)) + row("Average case value", money(bl.avg_case_value)) +
      row("Patient financing", bl.offers_financing == null ? null : (bl.offers_financing ? "Yes" + (bl.financing_provider ? " — " + bl.financing_provider : "") : "No")) +
      row("Target implants per month (12 months)", bl.target_implants_per_mo) + row("Target acceptance rate", bl.target_acceptance_pct != null ? bl.target_acceptance_pct + "%" : null) +
      '</table>';
    return h;
  }

  root.MeridianBrief = { build: build, focusPoints: focusPoints };
})(typeof self !== "undefined" ? self : this);
