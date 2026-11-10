/* Auth (GoTrue) client helpers: sessions, refresh, PKCE, redirects */
(function () {
  "use strict";
  const A = (App.auth = {});
  const PKCE_KEY = "sbc.pkce";

  const pub = (path, opts = {}) => App.request("auth/v1", path, { role: "anon", ...opts });
  A.pub = pub;
  A.user = (path, opts = {}) => App.request("auth/v1", path, { role: "user", ...opts });

  A.redirectUrl = () => location.origin + location.pathname;
  A.canRedirect = () => location.protocol === "http:" || location.protocol === "https:";

  /* ---------- PKCE ---------- */
  const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  A.pkceSupported = () => !!(window.crypto && crypto.subtle);
  A.usePkce = () => App.state.prefs.flow === "pkce" && A.pkceSupported();
  A.pkceParams = async () => {
    if (!A.usePkce()) return {};
    const arr = crypto.getRandomValues(new Uint8Array(48));
    const verifier = b64url(arr);
    const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
    localStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, connId: App.state.activeId, t: Date.now() }));
    return { code_challenge: challenge, code_challenge_method: "s256" };
  };

  /* ---------- session ---------- */
  A.saveSession = async (data) => {
    if (!data?.access_token) throw new Error("No access_token in response");
    const s = { access_token: data.access_token, refresh_token: data.refresh_token, expires_in: data.expires_in, expires_at: data.expires_at, token_type: data.token_type || "bearer", provider_token: data.provider_token, provider_refresh_token: data.provider_refresh_token, user: data.user || null };
    if (!s.expires_at) { const p = App.decodeJwt(s.access_token)?.payload; if (p?.exp) s.expires_at = p.exp; }
    App.setSession(s);
    if (!s.user) { try { await A.fetchUser(); } catch {} }
    return App.session();
  };
  A.fetchUser = async () => {
    const r = await A.user("/user");
    const s = App.session(); if (s) { s.user = r.data; App.setSession(s); }
    return r.data;
  };
  A.refresh = async () => {
    const s = App.session();
    if (!s?.refresh_token) throw new Error("No refresh token in session");
    const r = await pub("/token", { method: "POST", query: { grant_type: "refresh_token" }, body: { refresh_token: s.refresh_token } });
    return A.saveSession(r.data);
  };
  A.signOut = async (scope = "local") => {
    try { if (App.session()) await A.user("/logout", { method: "POST", query: { scope } }); }
    finally { App.setSession(null); }
  };
  A.tokenGrant = async (grant, body) => {
    const r = await pub("/token", { method: "POST", query: { grant_type: grant }, body });
    await A.saveSession(r.data);
    return r;
  };

  /* ---------- redirects (OAuth / magic links / PKCE) ---------- */
  A.handleRedirect = async () => {
    const hash = new URLSearchParams(location.hash.replace(/^#/, "").replace(/^\/[^?]*\??/, ""));
    const query = new URLSearchParams(location.search);
    const clean = () => history.replaceState(null, "", location.pathname + "#/auth");
    const err = hash.get("error_description") || query.get("error_description") || hash.get("error") || query.get("error");
    if (err) { clean(); App.toast("Auth error: " + err.replace(/\+/g, " "), "error", 8000); return true; }
    if (hash.get("access_token")) {
      const data = Object.fromEntries(hash.entries());
      clean();
      try { await A.saveSession(data); App.toast(`Signed in (${data.type || "redirect"})`, "success"); } catch (e) { App.toast(e.message, "error"); }
      return true;
    }
    const code = query.get("code");
    if (code) {
      const stored = JSON.parse(localStorage.getItem(PKCE_KEY) || "null");
      clean();
      if (!stored) { App.toast("Received an auth code but no PKCE verifier was found (link opened in another browser?).", "error", 8000); return true; }
      if (stored.connId && stored.connId !== App.state.activeId) App.setActive(stored.connId);
      try {
        await A.tokenGrant("pkce", { auth_code: code, code_verifier: stored.verifier });
        localStorage.removeItem(PKCE_KEY);
        App.toast("Signed in (PKCE)", "success");
      } catch (e) { App.toast("PKCE exchange failed: " + e.message, "error", 8000); }
      return true;
    }
    return false;
  };

  /* ---------- auto refresh ---------- */
  let refreshing = false;
  A.startAutoRefresh = () => setInterval(async () => {
    const s = App.session();
    if (!s || !s.refresh_token || !s.expires_at || refreshing || App.state.prefs.autoRefresh === false) return;
    if (s.expires_at - Date.now() / 1000 > 90) return;
    refreshing = true;
    try { await A.refresh(); } catch (e) { App.toast("Session refresh failed: " + e.message, "warn"); }
    finally { refreshing = false; }
  }, 15000);
})();
