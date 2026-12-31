// Powers resources.html: auth-gated resource library.
// Admin: drag-and-drop upload with document-type (Staff/Patient), training
// module, and a "pin to top" flag. Everyone: browse/download, organized as
//   1) Pinned modules (e.g. The Playbook) — absolute top of the page
//   2) Staff Documents   — grouped by training module
//   3) Patient Documents — grouped by training module
//   4) General           — anything left untagged (nothing gets hidden)
// Active Documents are grouped the way the Active Documents supplement is
// (Kevin, 2026-12-14): Part I by how often, Part II by the patient's stage,
// Part III the reference sheets. The order comes from js/supplement-sections.js,
// generated from the book's own supplement_order.py — never typed here.
(function () {
  var CATEGORY_LABELS = { general: "General", gp: "For General Dentists", specialist: "For Specialists" };
  var PINNED_MODULE = "The Playbook"; // always floats to the very top
  var NOT_TAUGHT = {};                // sessions this practice has not had yet
  var ONLY = +new URLSearchParams(window.location.search).get("session") || null; // from sessions.html

  async function main() {
    var client = window.getSupabaseClient && window.getSupabaseClient();
    if (!client) { show("#not-configured"); hide("#loading"); return; }

    var auth = await window.MeridianAuth.requireLogin("/login.html");
    if (!auth.user) return; // requireLogin already redirected

    // First-login onboarding gate: a non-admin client who hasn't completed the
    // onboarding questionnaire is sent there before seeing the portal.
    var isAdminEarly = auth.profile && auth.profile.role === "admin";

    // Bronze is a book-and-materials tier and does not include the portal
    // resource library. Server-side RLS enforces this too (v6 migration); this
    // check only spares them a page of empty shelves.
    if (!isAdminEarly && !window.MeridianAccess.canAccessPortal(auth.profile)) {
      window.location.replace("/account.html?noaccess=1");
      return;
    }

    // An owner signs in to look at a practice that has already done its set-up.
    var link = isAdminEarly ? null : (await client.from("practice_owners").select("practice_id").eq("owner_id", auth.user.id).maybeSingle()).data;
    if (!isAdminEarly && !link) {
      var ob = await client.from("onboarding_responses").select("user_id").eq("user_id", auth.user.id).maybeSingle();
      if (!ob.error && !ob.data) { window.location.href = "/onboarding.html"; return; }

      // Gold clients who have onboarded but not yet scheduled their nine
      // sessions are sent to the scheduler before seeing the portal.
      if (auth.profile && auth.profile.membership_tier === "gold") {
        var cs = await client.from("client_sessions").select("id").eq("user_id", auth.user.id).gt("session_number", 0).limit(1);
        if (!cs.error && (!cs.data || cs.data.length === 0)) { window.location.href = "/scheduling.html"; return; }
      }
      // Baselines no longer hold this page back (Kevin, 2026-12-31). Only goals.html waits for them.
    }
    if (!isAdminEarly) {
      var st = await client.rpc("homework_status");
      (st.data || []).forEach(function (x) { if (x.status === "upcoming") NOT_TAUGHT[x.session] = true; });
    }

    hide("#loading");
    show("#portal");

    document.getElementById("user-email").textContent = auth.user.email;
    document.getElementById("logout-btn").addEventListener("click", function () {
      window.MeridianAuth.logout();
    });

    // actsAsAdmin(), not role === "admin": an admin who has chosen "client
    // portal" must not see the upload panel, or it isn't the client's view.
    // Uploading is closed server-side by RLS regardless (v6 §7).
    window.MeridianPortalMode.mountBar(auth.profile);
    var isAdmin = window.MeridianPortalMode.actsAsAdmin(auth.profile);
    if (isAdmin) {
      show("#admin-panel");
      wireUpload(client);
      var eb = document.getElementById("portal-eyebrow");
      if (eb) eb.textContent = "Admin Portal";
      var pt = document.getElementById("portal-title");
      if (pt) pt.textContent = "Resources";
    }

    await loadResources(client, auth.profile, isAdmin);
  }

  // The four sections of the client library, in fixed display order.
  var SECTIONS = [
    { key: "playbook",         label: "The Playbook",
      blurb: "The full Implant Practice Playbook." },
    { key: "active-documents", label: "Active Documents",
      blurb: "Worksheets, scripts, letters, checklists and consent forms — print and use." },
    { key: "training",         label: "Training",
      blurb: "Presentations for team meetings and role-play." },
    { key: "guidance",         label: "Guidance",
      blurb: "Video walkthroughs." }
  ];

  function show(sel) { var el = document.querySelector(sel); if (el) el.style.display = ""; }
  function hide(sel) { var el = document.querySelector(sel); if (el) el.style.display = "none"; }

  async function loadResources(client, profile, isAdmin) {
    var res = await client
      .from("resources")
      .select("*")
      .order("pinned", { ascending: false })
      .order("sort_order", { ascending: true })
      .order("uploaded_at", { ascending: false });

    var list = document.getElementById("resource-list");
    list.innerHTML = "";

    if (res.error) {
      list.innerHTML = '<p style="color:#B4423C;">Could not load resources: ' + res.error.message + "</p>";
      return;
    }

    if (ONLY) {
      var note = document.createElement("p"), all = document.createElement("a");
      note.textContent = "Showing the materials for Session " + ONLY + ". ";
      all.href = "/resources.html"; all.textContent = "Show everything"; note.appendChild(all); list.appendChild(note);
      res.data = res.data.filter(function (r) { return r.session === ONLY; });
    }

    // Visibility: admins see all; clients see general + their own client_type.
    // (Server RLS also enforces this + any revoked access — this is belt-and-suspenders.)
    var visible = res.data.filter(function (r) {
      if (isAdmin) return true;
      if (r.category === "general") return true;
      // Not profile.client_type directly: an admin previewing the client portal
      // picks which library to look at from the mode bar.
      return r.category === window.MeridianPortalMode.effectiveClientType(profile);
    });


    // Four fixed sections, always in this order. A heading renders even when its
    // section is empty, so a client sees what is coming rather than assuming the
    // page is broken. Staff/Patient grouping still happens inside each band.
    SECTIONS.forEach(function (sec) {
      var mine = visible.filter(function (r) {
        return (r.section || "active-documents") === sec.key;
      });
      if (sec.key === "active-documents" && window.SUPPLEMENT_SECTIONS) {
        list.appendChild(renderSupplementBand(mine, sec.label, profile, isAdmin, client, sec.blurb));
        return;
      }
      list.appendChild(renderBand(mine, sec.label, sec.key === "playbook",
                                  profile, isAdmin, client, sec.blurb));
    });
  }

  // A top-level band (Pinned / Staff / Patient / General), with files grouped
  // by training module inside it.
  function renderBand(items, bandLabel, isPinnedBand, profile, isAdmin, client, blurb) {
    var band = document.createElement("div");
    band.style.marginBottom = "52px";

    var head = document.createElement("div");
    head.style.cssText = "display:flex; align-items:center; gap:12px; margin-bottom:18px;";
    var h = document.createElement("h3");
    h.style.margin = "0";
    h.textContent = bandLabel;
    head.appendChild(h);
    if (isPinnedBand) {
      var pin = document.createElement("span");
      pin.className = "badge";
      pin.textContent = "Pinned";
      head.appendChild(pin);
    }
    band.appendChild(head);

    if (blurb) {
      var sub = document.createElement("p");
      sub.textContent = blurb;
      sub.style.cssText = "margin:-8px 0 18px; font-size:0.86rem; color:var(--text-faint,#7A736A);";
      band.appendChild(sub);
    }

    // An empty section still shows its heading, so the shape of the library is
    // visible from day one and a missing upload is obvious to the admin.
    if (!items.length) {
      var empty = document.createElement("p");
      empty.textContent = isAdmin
        ? "Nothing here yet — upload above and choose this section."
        : "Coming soon.";
      empty.style.cssText = "font-size:0.86rem; font-style:italic; color:var(--text-faint,#9A938A);";
      band.appendChild(empty);
      return band;
    }

    // group by module
    var groups = {};
    items.forEach(function (r) {
      var key = r.module || "";
      (groups[key] = groups[key] || []).push(r);
    });
    // module order: pinned module first, then alphabetical, untagged ("") last
    var keys = Object.keys(groups).sort(function (a, b) {
      if (a === PINNED_MODULE) return -1;
      if (b === PINNED_MODULE) return 1;
      if (a === "") return 1;
      if (b === "") return -1;
      return a.localeCompare(b);
    });

    keys.forEach(function (mod) {
      if (mod && !(isPinnedBand && mod === PINNED_MODULE)) {
        var mh = document.createElement("h4");
        mh.style.cssText = "margin:22px 0 10px; color:var(--text-soft);";
        mh.textContent = mod;
        band.appendChild(mh);
      }
      groups[mod].forEach(function (r) { band.appendChild(renderRow(r, isAdmin, client, profile)); });
    });

    return band;
  }

  // ---- Active Documents, in the supplement's order --------------------------
  function norm(t) {
    return String(t || "").toLowerCase().replace(/&/g, " and ")
      .replace(/\.[a-z0-9]{2,4}$/, "").replace(/[^a-z0-9]+/g, " ").trim();
  }

  // -> { part, section, rank } or null. An explicit module naming a section wins;
  // otherwise the upload's title is matched to a document title (rule 33: by name).
  function placeOf(r) {
    var parts = window.SUPPLEMENT_SECTIONS || [];
    var mod = norm(r.module);
    var title = norm(r.title), best = null, bestLen = 0;
    for (var i = 0; i < parts.length; i++) {
      for (var j = 0; j < parts[i].sections.length; j++) {
        var sec = parts[i].sections[j];
        if (mod && mod === norm(sec.name)) return { part: i, section: j, rank: 999 };
        for (var k = 0; k < sec.docs.length; k++) {
          var d = norm(sec.docs[k]);
          var short = Math.min(d.length, title.length);
          if (short >= 10 && (title.indexOf(d) === 0 || d.indexOf(title) === 0) && short > bestLen) {
            best = { part: i, section: j, rank: k }; bestLen = short;
          }
        }
      }
    }
    return best;
  }

  function renderSupplementBand(items, bandLabel, profile, isAdmin, client, blurb) {
    var band = document.createElement("div");
    band.style.marginBottom = "52px";
    var h = document.createElement("h3");
    h.style.margin = "0 0 18px";
    h.textContent = bandLabel;
    band.appendChild(h);
    if (blurb) {
      var sub = document.createElement("p");
      sub.textContent = blurb + " Arranged like the Active Documents supplement: by when your team uses each one.";
      sub.style.cssText = "margin:-8px 0 18px; font-size:0.86rem; color:var(--text-faint,#7A736A);";
      band.appendChild(sub);
    }

    var parts = window.SUPPLEMENT_SECTIONS, buckets = {}, other = [];
    items.forEach(function (r) {
      var p = placeOf(r);
      if (!p) { other.push(r); return; }
      var key = p.part + ":" + p.section;
      (buckets[key] = buckets[key] || []).push({ r: r, rank: p.rank });
    });

    if (!items.length && !isAdmin) {
      var soon = document.createElement("p");
      soon.textContent = "Coming soon.";
      soon.style.cssText = "font-size:0.86rem; font-style:italic; color:var(--text-faint,#9A938A);";
      band.appendChild(soon);
      return band;
    }

    parts.forEach(function (part, i) {
      var any = part.sections.some(function (_, j) { return buckets[i + ":" + j]; });
      if (!any && !isAdmin) return;          // a client sees only shelves with something on them
      var ph = document.createElement("h4");
      ph.style.cssText = "margin:30px 0 4px; letter-spacing:0.08em; text-transform:uppercase; font-size:0.78rem; color:var(--gold-dim,#8C6D42);";
      ph.textContent = part.numeral + " · " + part.title;
      band.appendChild(ph);
      part.sections.forEach(function (sec, j) {
        var got = buckets[i + ":" + j];
        if (!got && !isAdmin) return;
        var sh = document.createElement("h4");
        sh.style.cssText = "margin:18px 0 2px; color:var(--text-soft);";
        sh.textContent = sec.name;
        band.appendChild(sh);
        var ss = document.createElement("p");
        ss.textContent = sec.sub;
        ss.style.cssText = "margin:0 0 10px; font-size:0.82rem; font-style:italic; color:var(--text-faint,#9A938A);";
        band.appendChild(ss);
        if (!got) {
          var none = document.createElement("p");
          none.textContent = "Nothing uploaded yet — " + sec.docs.length + " document(s) belong here.";
          none.style.cssText = "font-size:0.8rem; color:var(--text-faint,#9A938A); margin:0 0 8px;";
          band.appendChild(none);
          return;
        }
        got.sort(function (a, b) { return a.rank - b.rank; })
           .forEach(function (x) { band.appendChild(renderRow(x.r, isAdmin, client, profile)); });
      });
    });

    if (other.length) {
      var oh = document.createElement("h4");
      oh.style.cssText = "margin:30px 0 10px; color:var(--text-soft);";
      oh.textContent = "Other documents";
      band.appendChild(oh);
      other.forEach(function (r) { band.appendChild(renderRow(r, isAdmin, client, profile)); });
    }
    return band;
  }

  function renderRow(r, isAdmin, client, profile) {
    var row = document.createElement("div");
    row.className = "card";
    row.style.cssText = "display:flex; justify-content:space-between; align-items:center; padding:18px 22px; margin-bottom:10px;";

    var left = document.createElement("div");
    var title = document.createElement("div");
    title.style.fontWeight = "600";
    title.textContent = r.title;
    left.appendChild(title);
    if (r.session && (isAdmin || NOT_TAUGHT[r.session])) {
      var chip = document.createElement("span");
      chip.textContent = "Taught in Session " + r.session;
      chip.style.cssText = "display:inline-block; margin-top:4px; padding:2px 10px; border-radius:99px; background:#F1ECE2; color:#7A5C33; font-size:0.76rem; font-weight:700;";
      left.appendChild(chip);
    }
    if (r.description) {
      var desc = document.createElement("div");
      desc.style.cssText = "color:var(--text-faint); font-size:0.85rem; margin-top:2px;";
      desc.textContent = r.description;
      left.appendChild(desc);
    }
    row.appendChild(left);

    var right = document.createElement("div");
    right.style.cssText = "display:flex; gap:10px; align-items:center;";

    var dl = document.createElement("button");
    dl.className = "btn btn-outline-dark btn-sm";
    dl.textContent = "Download";
    dl.addEventListener("click", async function () {
      var c2 = window.getSupabaseClient();
      var signed = await c2.storage.from("resources").createSignedUrl(r.file_path, 60);
      if (signed.error) { alert("Couldn't generate a download link: " + signed.error.message); return; }
      window.open(signed.data.signedUrl, "_blank");
    });
    right.appendChild(dl);

    if (isAdmin) {
      var del = document.createElement("button");
      del.className = "btn btn-outline-dark btn-sm";
      del.textContent = "Remove";
      del.style.color = "#B4423C";
      del.addEventListener("click", async function () {
        if (!confirm('Remove "' + r.title + '"? This can\'t be undone.')) return;
        var c3 = window.getSupabaseClient();
        await c3.storage.from("resources").remove([r.file_path]);
        await c3.from("resources").delete().eq("id", r.id);
        loadResources(c3, profile, true);
      });
      right.appendChild(del);
    }

    row.appendChild(right);
    return row;
  }

  function wireUpload(client) {
    var zone = document.getElementById("drop-zone");
    var input = document.getElementById("file-input");
    var titleInput = document.getElementById("up-title");
    var descInput = document.getElementById("up-desc");
    var categorySelect = document.getElementById("up-category");
    var audienceSelect = document.getElementById("up-audience");
    var moduleInput = document.getElementById("up-module");
    var pinnedInput = document.getElementById("up-pinned");
    var status = document.getElementById("upload-status");
    var pendingFile = null;

    // Offer the supplement's sections in the module box. Active Documents file
    // themselves by title; a section typed here only overrides that.
    var dl = document.getElementById("module-list");
    (window.SUPPLEMENT_SECTIONS || []).forEach(function (part) {
      part.sections.forEach(function (sec) {
        var o = document.createElement("option");
        o.value = sec.name;
        dl && dl.appendChild(o);
      });
    });

    function setFile(file) {
      pendingFile = file;
      zone.querySelector(".dz-text").textContent = file ? file.name : "Drag a file here, or click to browse";
      if (file && !titleInput.value) titleInput.value = file.name.replace(/\.[a-zA-Z0-9]+$/, "");
    }

    zone.addEventListener("click", function () { input.click(); });
    input.addEventListener("change", function () { setFile(input.files[0] || null); });
    ["dragenter", "dragover"].forEach(function (evt) {
      zone.addEventListener(evt, function (e) { e.preventDefault(); zone.classList.add("dz-active"); });
    });
    ["dragleave", "drop"].forEach(function (evt) {
      zone.addEventListener(evt, function (e) { e.preventDefault(); zone.classList.remove("dz-active"); });
    });
    zone.addEventListener("drop", function (e) {
      var file = e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) setFile(file);
    });

    document.getElementById("upload-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      if (!pendingFile) { status.textContent = "Choose a file first."; status.style.color = "#B4423C"; return; }
      status.textContent = "Uploading..."; status.style.color = "var(--text-faint)";

      var path = Date.now() + "-" + pendingFile.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      var up = await client.storage.from("resources").upload(path, pendingFile);
      if (up.error) { status.textContent = "Upload failed: " + up.error.message; status.style.color = "#B4423C"; return; }

      var rowErr = (await client.from("resources").insert([{
        title: titleInput.value.trim() || pendingFile.name,
        description: descInput.value.trim(),
        file_path: path,
        category: categorySelect.value,
        section: (document.getElementById("up-section") || {}).value || "active-documents",
        audience: audienceSelect.value || null,
        module: moduleInput.value.trim() || null,
        session: +document.getElementById("up-session").value || null,
        pinned: !!pinnedInput.checked
      }])).error;
      if (rowErr) { status.textContent = "Saved file, but failed to record it: " + rowErr.message; status.style.color = "#B4423C"; return; }

      status.textContent = "Uploaded."; status.style.color = "#2E7D4F";
      document.getElementById("upload-form").reset();
      setFile(null);
      var auth = await window.MeridianAuth.requireLogin("/login.html");
      loadResources(client, auth.profile, true);
    });
  }

  document.addEventListener("DOMContentLoaded", main);
})();
