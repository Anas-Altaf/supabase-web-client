/* Auth view: every GoTrue flow — sessions, sign in/up, OTP, OAuth, anonymous, SSO, MFA, admin */
(function () {
  const { h } = App;
  const A = () => App.auth;
  const box = () => h("div");
  const card = (title, desc, ...kids) => h("div.card", h("div.card-head", h("div", h("h3", title), desc ? h("p", desc) : null)), h("div.stack", ...kids));
  const show = (out, r, title) => App.renderResult(out, r, { title, table: false });
  const run = (out, title, fn) => async () => { try { const r = await fn(); if (r) show(out, r, title); } catch (e) { show(out, e, "Error"); throw e; } };
  const meta = (ta) => App.parseJSON(ta.value, undefined);

  function redirectField() {
    const el = App.input({ value: App.auth.redirectUrl(), placeholder: "https://your-app/callback" });
    return { el, field: App.field("Redirect URL", el, "Must be listed in Auth → URL Configuration → Redirect URLs") };
  }

  /* ----- Session tab ----- */
  function sessionTab(root) {
    const out = box();
    const s = App.session();
    if (!s) {
      root.append(h("div.card.empty", h("div.big", "👤"), h("h3", "Not signed in"), h("p.muted", "Use the Sign in tab, or paste an existing session below."),
        h("div.row", { style: { justifyContent: "center" } }, h("button.btn", { onclick: pasteSession }, "Paste access/refresh token"))));
      return;
    }
    const jwt = App.decodeJwt(s.access_token)?.payload || {};
    const exp = s.expires_at ? s.expires_at * 1000 : null;
    const u = s.user || {};
    const scope = App.select([["local", "This session"], ["global", "All sessions (global)"], ["others", "Other sessions"]], "local", { style: { width: "200px" } });
    root.append(
      h("div.grid.grid-2",
        card("Current user", null,
          h("div.table-wrap", h("table.data", h("tbody", [
            ["ID", u.id || jwt.sub], ["Email", u.email || jwt.email], ["Phone", u.phone || jwt.phone], ["Role", jwt.role], ["AAL", jwt.aal], ["Anonymous", String(!!(u.is_anonymous ?? jwt.is_anonymous))],
            ["Providers", (u.app_metadata?.providers || []).join(", ")], ["Last sign-in", App.fmtTime(u.last_sign_in_at)],
            ["Expires", exp ? `${new Date(exp).toLocaleTimeString()} (${Math.round((exp - Date.now()) / 60000)} min)` : "?"],
          ].map(([k, v]) => h("tr", h("td", { style: { width: "130px" } }, h("strong", k)), h("td.mono", v ?? "—")))))),
          h("div.row",
            App.btn("↻ Refresh session", async () => { await A().refresh(); App.toast("Session refreshed", "success"); }),
            App.btn("Reload user", async () => { await A().fetchUser(); App.toast("User reloaded", "success"); }),
            h("label.inline-check", h("input", { type: "checkbox", checked: App.state.prefs.autoRefresh !== false, onchange: (e) => App.setPref("autoRefresh", e.target.checked) }), "Auto-refresh")),
          h("div.row", scope, App.btn("Sign out", async () => { await A().signOut(scope.value); App.toast("Signed out", "success"); }, "danger")),
          h("div.row",
            h("button.btn.sm", { onclick: () => App.copy(s.access_token) }, "Copy access token"),
            h("button.btn.sm", { onclick: () => App.copy(s.refresh_token || "") }, "Copy refresh token"),
            h("button.btn.sm", { onclick: () => App.copy(JSON.stringify(s, null, 2)) }, "Copy session JSON"))),
        card("Access token claims", "Decoded JWT payload", App.jsonTree(jwt))),
      updateUserCard(u),
      card("Raw user", null, App.jsonTree(u, 1)), out);
  }

  function pasteSession() {
    const at = h("textarea", { rows: 3, placeholder: "access_token" });
    const rt = App.input({ placeholder: "refresh_token (optional)" });
    App.modal({ title: "Set session manually", body: h("div.stack", App.field("Access token", at), App.field("Refresh token", rt)),
      actions: [{ label: "Cancel" }, { label: "Use session", kind: "primary", onClick: async () => {
        await A().saveSession({ access_token: at.value.trim(), refresh_token: rt.value.trim() || undefined });
        App.toast("Session set", "success");
      } }] });
  }

  function updateUserCard(u) {
    const email = App.input({ placeholder: u.email || "new@email.com" });
    const phone = App.input({ placeholder: u.phone || "+15551234567" });
    const pw = App.input({ type: "password", placeholder: "New password" });
    const nonce = App.input({ placeholder: "Reauth nonce (if 'Secure password change' is on)" });
    const data = h("textarea", { rows: 3, placeholder: JSON.stringify(u.user_metadata || { display_name: "Ada" }) });
    const out = box();
    return card("Update user", "PUT /auth/v1/user — leave fields blank to keep them",
      h("div.form-grid", App.field("Email", email), App.field("Phone", phone), App.field("Password", pw), App.field("Nonce", nonce)),
      App.field("user_metadata (JSON)", data),
      h("div.row",
        App.btn("Save", run(out, "Updated user", async () => {
          const body = {};
          if (email.value) body.email = email.value.trim();
          if (phone.value) body.phone = phone.value.trim();
          if (pw.value) body.password = pw.value;
          if (nonce.value) body.nonce = nonce.value.trim();
          if (data.value.trim()) body.data = meta(data);
          if (!Object.keys(body).length) throw new Error("Nothing to update");
          const r = await A().user("/user", { method: "PUT", body });
          const s = App.session(); if (s) { s.user = r.data; App.setSession(s); }
          return r;
        }), "primary"),
        App.btn("Send reauthentication code", run(out, "Reauthenticate", () => A().user("/reauthenticate"))),
        App.btn("Get linked identities", run(out, "Identities", async () => { const r = await A().user("/user"); return { ...r, data: r.data.identities }; }))),
      out);
  }

  /* ----- Sign in tab ----- */
  function signInTab(root, settings) {
    // Password
    const id = App.input({ placeholder: "email@example.com or +15551234567" });
    const pw = App.input({ type: "password", placeholder: "password" });
    const captcha = App.input({ placeholder: "Captcha token (only if CAPTCHA protection is on)" });
    const o1 = box();
    const isPhone = (v) => /^\+?\d[\d\s-]{5,}$/.test(v.trim());
    const pwCard = card("Email / phone + password", "POST /token?grant_type=password",
      h("div.form-grid", App.field("Email or phone", id), App.field("Password", pw)), App.field("Captcha", captcha),
      h("div.row", App.btn("Sign in", run(o1, "Signed in", async () => {
        const body = isPhone(id.value) ? { phone: id.value.trim(), password: pw.value } : { email: id.value.trim(), password: pw.value };
        if (captcha.value) body.gotrue_meta_security = { captcha_token: captcha.value.trim() };
        const r = await A().tokenGrant("password", body);
        App.toast("Signed in", "success"); return r;
      }), "primary")), o1);

    // OTP / magic link
    const otpId = App.input({ placeholder: "email@example.com or +15551234567" });
    const create = h("input", { type: "checkbox", checked: true });
    const channel = App.select([["sms", "SMS"], ["whatsapp", "WhatsApp"]], "sms", { style: { width: "130px" } });
    const otpData = h("textarea", { rows: 2, placeholder: '{"name":"Ada"}  (metadata for new users, optional)' });
    const rd = redirectField();
    const o2 = box();
    const otpCard = card("Magic link / one-time code", "POST /otp — emails a link + 6-digit code, or texts a code",
      h("div.form-grid", App.field("Email or phone", otpId), App.field("Phone channel", channel)), rd.field, App.field("Metadata", otpData),
      h("label.inline-check", create, "Create user if not found"),
      h("div.row", App.btn("Send", run(o2, "OTP sent", async () => {
        const v = otpId.value.trim();
        const body = { create_user: create.checked, data: meta(otpData) };
        if (isPhone(v)) Object.assign(body, { phone: v, channel: channel.value }); else Object.assign(body, { email: v }, await A().pkceParams());
        const r = await A().pub("/otp", { method: "POST", body, query: { redirect_to: isPhone(v) ? undefined : rd.el.value } });
        App.toast("Code / link sent", "success"); verId.value = v; return r;
      }), "primary")), o2);

    // Verify
    const verId = App.input({ placeholder: "email or phone used above" });
    const token = App.input({ placeholder: "123456" });
    const type = App.select(["email", "sms", "phone_change", "email_change", "magiclink", "signup", "invite", "recovery"], "email", { style: { width: "160px" } });
    const tokenHash = App.input({ placeholder: "token_hash from email template (alternative to code)" });
    const o3 = box();
    const verifyCard = card("Verify code", "POST /verify — exchanges a code or token_hash for a session",
      h("div.form-grid", App.field("Email or phone", verId), App.field("Code", token), App.field("Type", type)), App.field("Token hash", tokenHash),
      h("div.row", App.btn("Verify", run(o3, "Verified", async () => {
        const body = { type: type.value };
        if (tokenHash.value) body.token_hash = tokenHash.value.trim();
        else { body.token = token.value.trim(); if (isPhone(verId.value)) body.phone = verId.value.trim(); else body.email = verId.value.trim(); }
        const r = await A().pub("/verify", { method: "POST", body });
        if (r.data?.access_token) { await A().saveSession(r.data); App.toast("Signed in", "success"); }
        return r;
      }), "primary")), o3);

    // OAuth
    const ext = settings?.external || {};
    const known = Object.keys(ext).filter((k) => !["email", "phone", "saml", "anonymous_users"].includes(k));
    const enabled = known.filter((k) => ext[k]);
    const prov = App.input({ placeholder: "github, google, azure, apple, discord…", list: "providers-dl" });
    const scopes = App.input({ placeholder: "space-separated scopes (optional)" });
    const qp = App.input({ placeholder: "extra query params e.g. access_type=offline&prompt=consent" });
    const rd2 = redirectField();
    const go = async (p) => {
      if (!p) throw new Error("Choose a provider");
      if (!A().canRedirect()) throw new Error("OAuth redirects need this page served over http(s) — run a local server (see README).");
      const c = App.conn();
      const u = new URL(c.url + "/auth/v1/authorize");
      u.searchParams.set("provider", p);
      u.searchParams.set("redirect_to", rd2.el.value);
      if (scopes.value) u.searchParams.set("scopes", scopes.value);
      new URLSearchParams(qp.value).forEach((v, k) => u.searchParams.set(k, v));
      const pk = await A().pkceParams();
      Object.entries(pk).forEach(([k, v]) => u.searchParams.set(k, v));
      location.href = u.toString();
    };
    const oauthCard = card("OAuth provider", "GET /authorize — redirects to the provider, then back here",
      enabled.length ? h("div.row", enabled.map((p) => App.btn("Continue with " + p, () => go(p)))) : h("p.muted.small", settings ? "No OAuth providers enabled in this project." : "Couldn't read /settings; type a provider."),
      h("datalist#providers-dl", known.map((k) => h("option", { value: k }))),
      h("div.form-grid", App.field("Provider", prov), App.field("Scopes", scopes)), App.field("Query params", qp), rd2.field,
      h("div.row", App.btn("Redirect", () => go(prov.value.trim()), "primary")));

    // Anonymous
    const anonData = h("textarea", { rows: 2, placeholder: '{"plan":"trial"}' });
    const o4 = box();
    const anonCard = card("Anonymous sign-in", "POST /signup with no credentials " + (settings && !ext.anonymous_users ? "— ⚠ disabled in this project" : ""),
      App.field("Metadata", anonData),
      h("div.row", App.btn("Sign in anonymously", run(o4, "Anonymous session", async () => {
        const r = await A().pub("/signup", { method: "POST", body: { data: meta(anonData) || {} } });
        await A().saveSession(r.data); App.toast("Anonymous session created", "success"); return r;
      }), "primary")), o4);

    // SSO
    const ssoDomain = App.input({ placeholder: "company.com" });
    const ssoId = App.input({ placeholder: "provider_id UUID (alternative)" });
    const rd3 = redirectField();
    const o5 = box();
    const ssoCard = card("Enterprise SSO (SAML)", "POST /sso — returns the IdP URL",
      h("div.form-grid", App.field("Domain", ssoDomain), App.field("Provider ID", ssoId)), rd3.field,
      h("div.row", App.btn("Get SSO URL", run(o5, "SSO", async () => {
        const body = { redirect_to: rd3.el.value, skip_http_redirect: true, ...(await A().pkceParams()) };
        if (ssoId.value) body.provider_id = ssoId.value.trim(); else body.domain = ssoDomain.value.trim();
        const r = await A().pub("/sso", { method: "POST", body });
        if (r.data?.url) o5.appendChild(h("a.btn.primary", { href: r.data.url, style: { marginTop: "8px" } }, "Continue to IdP →"));
        return r;
      }), "primary")), o5);

    // ID token
    const idp = App.select(["google", "apple", "azure", "facebook", "keycloak", "kakao"], "google", { style: { width: "160px" } });
    const idt = h("textarea", { rows: 2, placeholder: "OIDC id_token from the provider SDK" });
    const nonce = App.input({ placeholder: "nonce (optional)" });
    const o6 = box();
    const idCard = card("Sign in with ID token", "POST /token?grant_type=id_token (native Google/Apple)",
      h("div.form-grid", App.field("Provider", idp), App.field("Nonce", nonce)), App.field("ID token", idt),
      h("div.row", App.btn("Sign in", run(o6, "Signed in", () => A().tokenGrant("id_token", { provider: idp.value, id_token: idt.value.trim(), nonce: nonce.value || undefined })), "primary")), o6);

    const flow = App.select([["pkce", "PKCE (recommended)"], ["implicit", "Implicit (tokens in URL hash)"]], App.state.prefs.flow, { style: { width: "240px" }, onchange: (e) => App.setPref("flow", e.target.value) });
    root.append(
      h("div.card.row", { style: { marginBottom: "16px" } }, h("strong", "Redirect flow"), flow,
        !A().pkceSupported() ? h("span.badge.yellow", "PKCE needs a secure context (https or localhost)") : null,
        !A().canRedirect() ? h("span.badge.yellow", "Opened via file:// — OAuth/magic-link redirects won't return here") : null),
      h("div.grid.grid-2", pwCard, otpCard, verifyCard, oauthCard, anonCard, ssoCard, idCard));
  }

  /* ----- Sign up / recovery tab ----- */
  function signUpTab(root) {
    const id = App.input({ placeholder: "email@example.com or +15551234567" });
    const pw = App.input({ type: "password", placeholder: "min 6 chars" });
    const data = h("textarea", { rows: 3, placeholder: '{"full_name":"Ada Lovelace"}' });
    const channel = App.select([["sms", "SMS"], ["whatsapp", "WhatsApp"]], "sms");
    const rd = redirectField();
    const o1 = box();
    const isPhone = (v) => /^\+?\d[\d\s-]{5,}$/.test(v.trim());
    const up = card("Sign up", "POST /signup",
      h("div.form-grid", App.field("Email or phone", id), App.field("Password", pw)), App.field("user_metadata (JSON)", data),
      h("div.form-grid", rd.field, App.field("Phone channel", channel)),
      h("div.row", App.btn("Create account", run(o1, "Sign up", async () => {
        const v = id.value.trim();
        const body = { password: pw.value, data: meta(data) };
        if (isPhone(v)) Object.assign(body, { phone: v, channel: channel.value }); else Object.assign(body, { email: v }, await A().pkceParams());
        const r = await A().pub("/signup", { method: "POST", body, query: { redirect_to: rd.el.value } });
        if (r.data?.access_token) { await A().saveSession(r.data); App.toast("Signed up & signed in", "success"); }
        else App.toast("Check your inbox/phone to confirm", "success");
        return r;
      }), "primary")), o1);

    // Link anonymous -> permanent
    const o0 = box();
    const s = App.session();
    const isAnon = s && (s.user?.is_anonymous || App.decodeJwt(s.access_token)?.payload?.is_anonymous);
    const linkEmail = App.input({ placeholder: "email@example.com" });
    const link = isAnon ? card("Convert anonymous user", "PUT /user with email, then set a password after verifying",
      App.field("Email", linkEmail), h("div.row", App.btn("Link email", run(o0, "Linked", () => A().user("/user", { method: "PUT", body: { email: linkEmail.value.trim() } })), "primary")), o0) : null;

    const recEmail = App.input({ placeholder: "email@example.com" });
    const rd2 = redirectField();
    const o2 = box();
    const rec = card("Reset password", "POST /recover — emails a recovery link; after returning here, update the password in Session → Update user",
      App.field("Email", recEmail), rd2.field,
      h("div.row", App.btn("Send recovery email", run(o2, "Recovery", async () => {
        const r = await A().pub("/recover", { method: "POST", body: { email: recEmail.value.trim(), ...(await A().pkceParams()) }, query: { redirect_to: rd2.el.value } });
        App.toast("Recovery email sent", "success"); return r;
      }), "primary")), o2);

    const resId = App.input({ placeholder: "email or phone" });
    const resType = App.select(["signup", "email_change", "sms", "phone_change"], "signup");
    const rd3 = redirectField();
    const o3 = box();
    const res = card("Resend confirmation", "POST /resend",
      h("div.form-grid", App.field("Email or phone", resId), App.field("Type", resType)), rd3.field,
      h("div.row", App.btn("Resend", run(o3, "Resend", async () => {
        const v = resId.value.trim();
        const body = { type: resType.value, ...(isPhone(v) ? { phone: v } : { email: v }), options: { email_redirect_to: rd3.el.value } };
        const r = await A().pub("/resend", { method: "POST", body, query: { redirect_to: rd3.el.value } });
        App.toast("Sent", "success"); return r;
      }), "primary")), o3);

    root.append(h("div.grid.grid-2", up, link, rec, res));
  }

  /* ----- MFA tab ----- */
  function mfaTab(root) {
    const s = App.session();
    if (!s) { root.appendChild(h("div.card.empty", "Sign in first to manage MFA factors.")); return; }
    const out = box();
    const list = box();
    const jwt = App.decodeJwt(s.access_token)?.payload || {};
    const verifyFlow = (factor) => {
      const code = App.input({ placeholder: "6-digit code", inputmode: "numeric", autocomplete: "one-time-code" });
      let challengeId = null;
      const status = h("p.muted.small", "Creating challenge…");
      const m = App.modal({ title: `Verify ${factor.friendly_name || factor.factor_type}`, body: h("div.stack", status, App.field("Code", code)), actions: [
        { label: "Cancel" },
        { label: "Verify", kind: "primary", onClick: async () => {
          if (!challengeId) throw new Error("Challenge not ready");
          const r = await A().user(`/factors/${factor.id}/verify`, { method: "POST", body: { challenge_id: challengeId, code: code.value.trim() } });
          await A().saveSession(r.data);
          App.toast("MFA verified — session is now aal2", "success"); drawFactors();
        } }] });
      A().user(`/factors/${factor.id}/challenge`, { method: "POST", body: factor.factor_type === "phone" ? { channel: "sms" } : {} })
        .then((r) => { challengeId = r.data.id; status.textContent = `Challenge ${r.data.id} created${r.data.expires_at ? ", expires " + new Date(r.data.expires_at * 1000).toLocaleTimeString() : ""}.`; })
        .catch((e) => { status.textContent = e.message; status.style.color = "var(--danger)"; });
      return m;
    };
    const drawFactors = async () => {
      list.innerHTML = "";
      let factors = [];
      try { factors = (await A().user("/user")).data.factors || []; } catch (e) { list.appendChild(h("div.callout.error", e.message)); return; }
      if (!factors.length) { list.appendChild(h("p.muted", "No factors enrolled.")); return; }
      list.appendChild(App.dataGrid(factors.map((f) => ({ id: f.id, name: f.friendly_name || "", type: f.factor_type, status: f.status, created: App.fmtTime(f.created_at) })), {
        actions: (row) => { const f = factors.find((x) => x.id === row.id); return [
          h("button.btn.sm", { onclick: () => verifyFlow(f) }, f.status === "verified" ? "Challenge" : "Verify"),
          h("button.btn.sm.danger", { onclick: async () => { if (await App.confirm("Unenroll factor", "Remove this factor? Requires an aal2 session if it's verified.")) { try { await A().user("/factors/" + f.id, { method: "DELETE" }); App.toast("Factor removed", "success"); drawFactors(); } catch (e) { App.toast(e.message, "error"); } } } }, "Unenroll")]; } }));
    };
    const ftype = App.select([["totp", "TOTP (authenticator app)"], ["phone", "Phone (SMS)"]], "totp");
    const fname = App.input({ placeholder: "My phone" });
    const issuer = App.input({ placeholder: "Issuer (optional)" });
    const fphone = App.input({ placeholder: "+15551234567 (phone factor)" });
    const enrollOut = box();
    root.append(h("div.grid.grid-2",
      card("Assurance level", "From the current access token",
        h("div.row", h("span.badge." + (jwt.aal === "aal2" ? "green" : "yellow"), "Current: " + (jwt.aal || "?")), (jwt.amr || []).map((a) => h("span.badge", a.method + " · " + App.fmtTime(a.timestamp * 1000))))),
      card("Enroll a factor", "POST /factors",
        h("div.form-grid", App.field("Type", ftype), App.field("Friendly name", fname), App.field("Issuer", issuer), App.field("Phone", fphone)),
        h("div.row", App.btn("Enroll", async () => {
          const body = { factor_type: ftype.value, friendly_name: fname.value || undefined };
          if (ftype.value === "totp" && issuer.value) body.issuer = issuer.value;
          if (ftype.value === "phone") body.phone = fphone.value.trim();
          const r = await A().user("/factors", { method: "POST", body });
          enrollOut.innerHTML = "";
          const f = r.data;
          if (f.totp) enrollOut.append(h("div.stack", { style: { alignItems: "flex-start" } }, h("p.small", "Scan with your authenticator app, then click Verify."),
            h("img", { src: f.totp.qr_code, alt: "TOTP QR code", style: { width: "180px", background: "#fff", padding: "8px", borderRadius: "8px" } }),
            h("div.row", h("code", f.totp.secret), h("button.btn.sm", { onclick: () => App.copy(f.totp.secret) }, "Copy secret"))));
          enrollOut.appendChild(h("div.row", { style: { marginTop: "8px" } }, h("button.btn.primary", { onclick: () => verifyFlow({ ...f, factor_type: ftype.value }) }, "Verify now")));
          drawFactors();
        }, "primary")), enrollOut)),
      h("div.card", { style: { marginTop: "16px" } }, h("div.card-head", h("h3", "Enrolled factors"), App.btn("↻", drawFactors, "sm")), list), out);
    drawFactors();
  }

  /* ----- Admin tab (service role) ----- */
  function adminTab(root) {
    const c = App.conn();
    if (!c.serviceKey) { root.appendChild(h("div.callout.warn", "Admin endpoints require a service_role / secret key. Edit the connection to add one.")); return; }
    const adm = (path, opts = {}) => App.request("auth/v1", path, { role: "service", ...opts });
    const st = { page: 1, per: 50 };
    const listBox = box(), out = box();
    const pager = h("div.row");
    const load = async () => {
      listBox.innerHTML = "Loading…";
      try {
        const r = await adm("/admin/users", { query: { page: st.page, per_page: st.per } });
        const users = r.data.users || [];
        listBox.innerHTML = "";
        listBox.appendChild(App.dataGrid(users.map((u) => ({ id: u.id, email: u.email || "", phone: u.phone || "", provider: u.app_metadata?.provider || "", confirmed: u.email_confirmed_at || u.phone_confirmed_at ? "✔" : "", anonymous: u.is_anonymous ? "✔" : "", banned: u.banned_until && new Date(u.banned_until) > new Date() ? "until " + App.fmtTime(u.banned_until) : "", last_sign_in: App.fmtTime(u.last_sign_in_at), created: App.fmtTime(u.created_at) })), {
          onRowClick: (row) => App.modal({ title: row.email || row.id, wide: true, body: App.jsonTree(users.find((u) => u.id === row.id), 0) }),
          actions: (row) => [
            h("button.btn.sm", { onclick: () => editUser(users.find((u) => u.id === row.id)) }, "Edit"),
            h("button.btn.sm.danger", { onclick: async () => { if (await App.confirm("Delete user", `Delete ${row.email || row.id}?`)) { try { await adm("/admin/users/" + row.id, { method: "DELETE" }); App.toast("User deleted", "success"); load(); } catch (e) { App.toast(e.message, "error"); } } } }, "Delete")] }));
        pager.innerHTML = "";
        pager.append(h("span.small.muted", `Page ${st.page}${r.data.total ? " · " + r.data.total + " users" : ""}`), h("span", { style: { flex: 1 } }),
          h("button.btn.sm", { disabled: st.page <= 1, onclick: () => { st.page--; load(); } }, "‹ Prev"), h("button.btn.sm", { disabled: users.length < st.per, onclick: () => { st.page++; load(); } }, "Next ›"));
      } catch (e) { listBox.innerHTML = ""; listBox.appendChild(h("div.callout.error", e.message)); }
    };
    const editUser = (u) => {
      const f = { email: App.input({ value: u.email || "" }), phone: App.input({ value: u.phone || "" }), password: App.input({ type: "password", placeholder: "unchanged" }), ban: App.select([["", "— no change —"], ["none", "Unban"], ["1h", "1 hour"], ["24h", "24 hours"], ["168h", "7 days"], ["876000h", "Forever"]], ""),
        um: h("textarea", { rows: 3, value: JSON.stringify(u.user_metadata || {}, null, 2) }), am: h("textarea", { rows: 3, value: JSON.stringify(u.app_metadata || {}, null, 2) }), confirm: h("input", { type: "checkbox" }) };
      App.modal({ title: "Edit user", wide: true, body: h("div.stack", h("div.form-grid", App.field("Email", f.email), App.field("Phone", f.phone), App.field("Password", f.password), App.field("Ban", f.ban)), App.field("user_metadata", f.um), App.field("app_metadata", f.am), h("label.inline-check", f.confirm, "Mark email/phone confirmed")),
        actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: async () => {
          const body = { user_metadata: App.parseJSON(f.um.value, {}), app_metadata: App.parseJSON(f.am.value, {}) };
          if (f.email.value !== (u.email || "")) body.email = f.email.value;
          if (f.phone.value !== (u.phone || "")) body.phone = f.phone.value;
          if (f.password.value) body.password = f.password.value;
          if (f.ban.value) body.ban_duration = f.ban.value;
          if (f.confirm.checked) { body.email_confirm = true; body.phone_confirm = true; }
          await adm("/admin/users/" + u.id, { method: "PUT", body }); App.toast("User updated", "success"); load();
        } }] });
    };
    const ce = App.input({ placeholder: "email" }), cp = App.input({ type: "password", placeholder: "password (optional)" }), cph = App.input({ placeholder: "phone (optional)" });
    const cconf = h("input", { type: "checkbox", checked: true }), cmeta = h("textarea", { rows: 2, placeholder: '{"name":"Ada"}' });
    const ie = App.input({ placeholder: "invitee@email.com" });
    const ge = App.input({ placeholder: "email" }), gt = App.select(["magiclink", "signup", "invite", "recovery", "email_change_current", "email_change_new"], "magiclink"), gp = App.input({ type: "password", placeholder: "password (signup only)" }), gn = App.input({ placeholder: "new email (email_change)" });
    root.append(
      h("div.card", h("div.card-head", h("div", h("h3", "Users"), h("p", "GET /admin/users")), h("div.row", App.select([["25", "25"], ["50", "50"], ["100", "100"]], "50", { style: { width: "80px" }, onchange: (e) => { st.per = +e.target.value; st.page = 1; load(); } }), App.btn("↻", load, "sm"))), listBox, h("div", { style: { marginTop: "8px" } }, pager)),
      h("div.grid.grid-3", { style: { marginTop: "16px" } },
        card("Create user", "POST /admin/users", App.field("Email", ce), App.field("Phone", cph), App.field("Password", cp), App.field("user_metadata", cmeta), h("label.inline-check", cconf, "Auto-confirm"),
          h("div.row", App.btn("Create", run(out, "Created user", async () => { const r = await adm("/admin/users", { method: "POST", body: { email: ce.value || undefined, phone: cph.value || undefined, password: cp.value || undefined, email_confirm: cconf.checked, phone_confirm: cconf.checked, user_metadata: meta(cmeta) } }); App.toast("User created", "success"); load(); return r; }), "primary"))),
        card("Invite user", "POST /invite", App.field("Email", ie), h("div.row", App.btn("Send invite", run(out, "Invite", async () => { const r = await adm("/invite", { method: "POST", body: { email: ie.value.trim() } }); App.toast("Invite sent", "success"); return r; }), "primary"))),
        card("Generate link", "POST /admin/generate_link — no email is sent", App.field("Type", gt), App.field("Email", ge), App.field("Password", gp), App.field("New email", gn),
          h("div.row", App.btn("Generate", run(out, "Link", () => adm("/admin/generate_link", { method: "POST", body: { type: gt.value, email: ge.value.trim(), password: gp.value || undefined, new_email: gn.value || undefined, redirect_to: A().redirectUrl() } })), "primary")))),
      out);
    load();
  }

  /* ----- Settings tab ----- */
  function settingsTab(root, settings, err) {
    if (!settings) { root.appendChild(h("div.callout.error", "Could not load /auth/v1/settings: " + (err?.message || ""))); return; }
    const ext = settings.external || {};
    root.append(
      h("div.grid.grid-3",
        h("div.card", h("h4", "Sign-ups"), h("h3", settings.disable_signup ? "Disabled" : "Enabled")),
        h("div.card", h("h4", "Email autoconfirm"), h("h3", settings.mailer_autoconfirm ? "On" : "Off")),
        h("div.card", h("h4", "Phone autoconfirm"), h("h3", settings.phone_autoconfirm ? "On" : "Off")),
        h("div.card", h("h4", "SMS provider"), h("h3", settings.sms_provider || "—")),
        h("div.card", h("h4", "SAML"), h("h3", settings.saml_enabled ? "On" : "Off"))),
      h("div.card", { style: { marginTop: "16px" } }, h("h3", "Providers"), h("div.row", { style: { marginTop: "8px" } }, Object.entries(ext).sort((a, b) => b[1] - a[1]).map(([k, v]) => h("span.badge" + (v ? ".green" : ""), (v ? "● " : "○ ") + k)))),
      h("div.card", h("h3", "Raw"), App.jsonTree(settings, 1)));
  }

  /* ----- JWT tab ----- */
  function jwtTab(root) {
    const ta = h("textarea", { rows: 5, placeholder: "Paste any JWT", value: App.session()?.access_token || "" });
    const out = box();
    const decode = () => {
      out.innerHTML = "";
      const d = App.decodeJwt(ta.value.trim());
      if (!d) { if (ta.value.trim()) out.appendChild(h("div.callout.error", "Not a valid JWT")); return; }
      const p = d.payload;
      out.append(h("div.row", { style: { margin: "8px 0" } }, p.role ? h("span.badge.blue", "role: " + p.role) : null, p.exp ? h("span.badge." + (p.exp * 1000 > Date.now() ? "green" : "red"), (p.exp * 1000 > Date.now() ? "expires " : "expired ") + new Date(p.exp * 1000).toLocaleString()) : null, p.iss ? h("span.badge", p.iss) : null),
        h("div.grid.grid-2", h("div.card", h("h4", "Header"), App.jsonTree(d.header)), h("div.card", h("h4", "Payload"), App.jsonTree(p))));
    };
    ta.addEventListener("input", decode);
    root.append(h("div.card", App.field("Token", ta), h("p.muted.small", "Decoded locally — the signature is not verified.")), out);
    decode();
  }

  App.views.auth = {
    title: "Authentication", icon: "🔐", section: "Services",
    render(root, params) {
      if (!App.requireConn(root)) return;
      let tab = params.get("tab") || (App.session() ? "session" : "signin");
      let settings = null, settingsErr = null;
      const body = h("div");
      const draw = () => {
        body.innerHTML = "";
        ({ session: sessionTab, signin: (r) => signInTab(r, settings), signup: signUpTab, mfa: mfaTab, admin: adminTab, settings: (r) => settingsTab(r, settings, settingsErr), jwt: jwtTab })[tab](body);
      };
      const badge = h("span");
      const drawBadge = () => {
        const s = App.session();
        badge.replaceChildren(s ? h("span.badge.green", "👤 " + (s.user?.email || s.user?.phone || (s.user?.is_anonymous ? "anonymous" : "signed in"))) : h("span.badge", "signed out"));
      };
      drawBadge();
      root.append(
        h("div.view-head", h("div", h("h2", "Authentication"), h("p", "Every Supabase Auth flow, against /auth/v1.")), badge),
        App.tabs([["session", "Session"], ["signin", "Sign in"], ["signup", "Sign up & recovery"], ["mfa", "MFA"], ["admin", "Admin users"], ["settings", "Project settings"], ["jwt", "JWT decoder"]], tab, (t) => { tab = t; history.replaceState(null, "", "#/auth?tab=" + t); draw(); }),
        body);
      draw();
      A().pub("/settings").then((r) => { settings = r.data; if (tab === "signin" || tab === "settings") draw(); }).catch((e) => { settingsErr = e; if (tab === "settings") draw(); });
      return App.on("session", () => { drawBadge(); if (tab === "session") draw(); });
    },
  };
})();
