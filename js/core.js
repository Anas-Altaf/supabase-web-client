/* Core: storage, state, events, HTTP client, helpers. Exposes window.App */
(function () {
  "use strict";
  const App = (window.App = window.App || {});
  App.views = {};

  /* ---------- localStorage ---------- */
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
    del(k) { try { localStorage.removeItem(k); } catch {} },
  };
  const K = { conns: "sbc.connections", active: "sbc.active", sessions: "sbc.sessions", history: "sbc.history", prefs: "sbc.prefs", pkce: "sbc.pkce" };

  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

  // Migrate data from the original single-file version
  (function migrate() {
    if (localStorage.getItem(K.conns)) return;
    try {
      const old = JSON.parse(localStorage.getItem("supabase-connections") || "[]");
      if (!old.length) return;
      LS.set(K.conns, old.map((c) => ({ id: String(c.id || uid()), name: c.name || "Project", url: c.url, key: c.key, serviceKey: "", customToken: c.token || "", schema: "public" })));
      const a = localStorage.getItem("supabase-active-connection");
      if (a) LS.set(K.active, String(a));
    } catch {}
  })();

  /* ---------- state ---------- */
  const state = {
    conns: LS.get(K.conns, []),
    activeId: LS.get(K.active, null),
    sessions: LS.get(K.sessions, {}),
    history: LS.get(K.history, []),
    prefs: Object.assign({ role: "auto", theme: "dark", flow: "pkce" }, LS.get(K.prefs, {})),
    schema: null, // parsed OpenAPI for active connection
  };
  App.state = state;

  /* ---------- events ---------- */
  const listeners = {};
  App.on = (ev, fn) => ((listeners[ev] = listeners[ev] || []).push(fn), () => (listeners[ev] = listeners[ev].filter((f) => f !== fn)));
  App.emit = (ev, data) => (listeners[ev] || []).forEach((fn) => { try { fn(data); } catch (e) { console.error(e); } });

  /* ---------- connections ---------- */
  App.conn = () => state.conns.find((c) => c.id === state.activeId) || null;
  App.saveConns = () => LS.set(K.conns, state.conns);
  App.upsertConn = (c) => {
    c.url = (c.url || "").trim().replace(/\/+$/, "");
    const i = state.conns.findIndex((x) => x.id === c.id);
    if (i >= 0) state.conns[i] = { ...state.conns[i], ...c };
    else state.conns.push({ id: uid(), schema: "public", ...c });
    App.saveConns();
    const saved = i >= 0 ? state.conns[i] : state.conns[state.conns.length - 1];
    if (!state.activeId || saved.id === state.activeId) App.setActive(saved.id);
    else App.emit("conns");
    return saved;
  };
  App.removeConn = (id) => {
    state.conns = state.conns.filter((c) => c.id !== id);
    delete state.sessions[id];
    LS.set(K.sessions, state.sessions);
    App.saveConns();
    if (state.activeId === id) App.setActive(state.conns[0]?.id || null);
    else App.emit("conns");
  };
  App.setActive = (id) => {
    state.activeId = id;
    state.schema = null;
    LS.set(K.active, id);
    const c = App.conn();
    if (c) { c.lastUsed = Date.now(); App.saveConns(); }
    App.emit("conns");
    App.emit("active");
    App.emit("session");
  };

  /* ---------- prefs ---------- */
  App.setPref = (k, v) => { state.prefs[k] = v; LS.set(K.prefs, state.prefs); App.emit("prefs", k); };

  /* ---------- sessions ---------- */
  App.session = () => (state.activeId && state.sessions[state.activeId]) || null;
  App.setSession = (s) => {
    if (!state.activeId) return;
    if (s) {
      if (!s.expires_at && s.expires_in) s.expires_at = Math.floor(Date.now() / 1000) + Number(s.expires_in);
      state.sessions[state.activeId] = s;
    } else delete state.sessions[state.activeId];
    LS.set(K.sessions, state.sessions);
    App.emit("session");
  };

  /* ---------- helpers ---------- */
  App.uid = uid;
  App.isJwt = (t) => typeof t === "string" && t.split(".").length === 3;
  App.decodeJwt = (t) => {
    try {
      const [h, p] = t.split(".").slice(0, 2).map((s) => JSON.parse(decodeURIComponent(escape(atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "="))))));
      return { header: h, payload: p };
    } catch { return null; }
  };
  App.keyInfo = (k) => {
    if (!k) return { kind: "none", label: "none" };
    if (k.startsWith("sb_publishable_")) return { kind: "publishable", label: "publishable" };
    if (k.startsWith("sb_secret_")) return { kind: "secret", label: "secret" };
    const d = App.isJwt(k) && App.decodeJwt(k);
    if (d) return { kind: "jwt", label: d.payload.role || "jwt", ref: d.payload.ref, payload: d.payload };
    return { kind: "unknown", label: "unknown" };
  };
  App.projectRef = (c) => { try { return new URL(c.url).hostname.split(".")[0]; } catch { return ""; } };
  App.esc = (s) => String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  App.fmtBytes = (n) => { if (n == null) return ""; const u = ["B", "KB", "MB", "GB"]; let i = 0; while (n >= 1024 && i < 3) { n /= 1024; i++; } return n.toFixed(i ? 1 : 0) + " " + u[i]; };
  App.fmtTime = (ts) => (ts ? new Date(ts).toLocaleString() : "");
  App.ago = (ts) => { const s = Math.round((Date.now() - ts) / 1000); if (s < 60) return s + "s ago"; if (s < 3600) return Math.round(s / 60) + "m ago"; if (s < 86400) return Math.round(s / 3600) + "h ago"; return Math.round(s / 86400) + "d ago"; };
  App.parseJSON = (txt, fallback) => { if (txt == null || String(txt).trim() === "") return fallback; return JSON.parse(txt); };
  App.copy = async (text) => { try { await navigator.clipboard.writeText(text); App.toast("Copied to clipboard", "success"); } catch { App.toast("Copy failed", "error"); } };
  App.download = (name, content, type = "application/json") => {
    const blob = content instanceof Blob ? content : new Blob([content], { type });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  /* ---------- auth header resolution ---------- */
  // role: auto | anon | user | service | custom
  App.effectiveRole = () => {
    const r = state.prefs.role;
    if (r !== "auto") return r;
    if (App.session()) return "user";
    if (App.conn()?.customToken) return "custom";
    return "anon";
  };
  App.authHeaders = (roleOverride) => {
    const c = App.conn();
    if (!c) throw new Error("No active connection. Add one in Connections.");
    const role = roleOverride || App.effectiveRole();
    let apikey = c.key, bearer = null;
    if (role === "service") {
      if (!c.serviceKey) throw new Error("This connection has no service_role / secret key.");
      apikey = c.serviceKey;
      bearer = App.isJwt(c.serviceKey) ? c.serviceKey : null;
    } else if (role === "user") {
      const s = App.session();
      if (!s) throw new Error("No user session. Sign in first (Auth).");
      bearer = s.access_token;
    } else if (role === "custom") {
      if (!c.customToken) throw new Error("No custom access token set on this connection.");
      bearer = c.customToken;
    } else bearer = App.isJwt(c.key) ? c.key : null; // new sb_publishable keys go in apikey only
    const h = { apikey };
    if (bearer) h.Authorization = "Bearer " + bearer;
    return h;
  };

  /* ---------- history ---------- */
  const MAX_HISTORY = 100;
  function logHistory(entry) {
    state.history.unshift(entry);
    if (state.history.length > MAX_HISTORY) state.history.length = MAX_HISTORY;
    LS.set(K.history, state.history);
    App.emit("history");
  }
  App.clearHistory = () => { state.history = []; LS.set(K.history, []); App.emit("history"); };

  App.toCurl = ({ method, url, headers = {}, body }) => {
    const q = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";
    let out = `curl -X ${method} ${q(url)}`;
    for (const [k, v] of Object.entries(headers)) out += ` \\\n  -H ${q(k + ": " + v)}`;
    if (body != null && body !== "") out += ` \\\n  --data-raw ${q(typeof body === "string" ? body : "<binary>")}`;
    return out;
  };

  /* ---------- HTTP ---------- */
  class ApiError extends Error { constructor(msg, result) { super(msg); this.result = result; } }
  App.ApiError = ApiError;

  function errMessage(data, res) {
    if (data && typeof data === "object") return data.msg || data.message || data.error_description || data.error || data.hint || JSON.stringify(data);
    return (typeof data === "string" && data.slice(0, 300)) || `${res.status} ${res.statusText}`;
  }

  /**
   * App.request(service, path, opts)
   * service: "rest/v1" | "auth/v1" | "storage/v1" | "functions/v1" | "" (absolute path)
   * opts: { method, query, body, headers, role, auth:false, raw (blob), noThrow }
   */
  App.request = async function (service, path, opts = {}) {
    const c = App.conn();
    if (!c) throw new Error("No active connection. Add one in Connections.");
    const method = (opts.method || "GET").toUpperCase();
    const base = c.url + (service ? "/" + service : "");
    const url = new URL(base + (path || ""));
    if (opts.query) for (const [k, v] of Object.entries(opts.query)) {
      if (v === undefined || v === null || v === "") continue;
      (Array.isArray(v) ? v : [v]).forEach((x) => url.searchParams.append(k, x));
    }
    const headers = { ...(opts.auth === false ? { apikey: c.key } : App.authHeaders(opts.role)), ...(opts.headers || {}) };
    Object.keys(headers).forEach((k) => headers[k] === undefined && delete headers[k]);
    let body = opts.body;
    if (body !== undefined && body !== null && !(body instanceof Blob) && !(body instanceof FormData) && typeof body !== "string") {
      body = JSON.stringify(body);
      if (!Object.keys(headers).some((k) => k.toLowerCase() === "content-type")) headers["Content-Type"] = "application/json";
    }
    const t0 = performance.now();
    const entry = { id: uid(), time: Date.now(), method, url: url.toString(), headers, body: typeof body === "string" ? body : body ? "<binary>" : undefined };
    let res;
    try {
      res = await fetch(url, { method, headers, body: method === "GET" || method === "HEAD" ? undefined : body });
    } catch (e) {
      entry.status = 0; entry.ms = Math.round(performance.now() - t0); entry.error = e.message;
      logHistory(entry);
      throw new ApiError("Network error: " + e.message + " (check URL, CORS, or connectivity)", { ok: false, status: 0, data: { error: e.message }, ms: entry.ms, url: entry.url, method });
    }
    let data;
    const ct = res.headers.get("content-type") || "";
    if (opts.raw && res.ok) data = await res.blob();
    else {
      const text = await res.text();
      if (text && (ct.includes("json") || /^[\[{]/.test(text.trim()))) { try { data = JSON.parse(text); } catch { data = text; } }
      else data = text || null;
    }
    const ms = Math.round(performance.now() - t0);
    const range = res.headers.get("content-range");
    const count = range && range.includes("/") ? (range.split("/")[1] === "*" ? null : Number(range.split("/")[1])) : null;
    const hdrs = {}; res.headers.forEach((v, k) => (hdrs[k] = v));
    const result = { ok: res.ok, status: res.status, statusText: res.statusText, data, headers: hdrs, ms, count, range, url: url.toString(), method };
    entry.status = res.status; entry.ms = ms;
    logHistory(entry);
    if (!res.ok && !opts.noThrow) throw new ApiError(errMessage(data, res), result);
    return result;
  };

  /* ---------- DOM: let append()/prepend() skip null/false like h() does ---------- */
  ["append", "prepend", "replaceChildren"].forEach((m) => {
    const orig = Element.prototype[m];
    Element.prototype[m] = function (...nodes) { return orig.apply(this, nodes.flat(Infinity).filter((n) => n != null && n !== false)); };
  });

  /* ---------- tiny DOM builder ---------- */
  // h("div.card#id", {onclick, class, style, ...attrs}, ...children)
  App.h = function h(sel, attrs, ...kids) {
    if (attrs == null || typeof attrs !== "object" || attrs instanceof Node || Array.isArray(attrs)) { kids.unshift(attrs); attrs = {}; }
    const m = sel.match(/^([a-z0-9-]+)?((?:[.#][\w-]+)*)$/i) || [];
    const el = document.createElement(m[1] || "div");
    (m[2] || "").replace(/([.#])([\w-]+)/g, (_, t, n) => (t === "." ? el.classList.add(n) : (el.id = n)));
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === "class") String(v).split(/\s+/).filter(Boolean).forEach((c) => el.classList.add(c));
      else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
      else if (k === "html") el.innerHTML = v;
      else if (k in el && k !== "list" && k !== "form" && typeof v !== "string") el[k] = v;
      else if (k === "value") el.value = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    const add = (k) => {
      if (k == null || k === false) return;
      if (Array.isArray(k)) return k.forEach(add);
      el.appendChild(k instanceof Node ? k : document.createTextNode(String(k)));
    };
    kids.forEach(add);
    return el;
  };
})();
