/* App shell: router, top bar, theme, boot */
(function () {
  "use strict";
  const { h } = App;
  const ORDER = ["connections", "schema", "data", "rpc", "auth", "storage", "realtime", "functions", "console", "history"];
  let cleanup = null;

  function applyTheme() { document.documentElement.dataset.theme = App.state.prefs.theme; }

  function renderNav() {
    const nav = document.getElementById("nav");
    nav.innerHTML = "";
    let section = null;
    const cur = currentRoute().name;
    ORDER.forEach((id) => {
      const v = App.views[id]; if (!v) return;
      if (v.section !== section) { section = v.section; nav.appendChild(h("div.nav-section", section)); }
      nav.appendChild(h("a" + (id === cur ? ".active" : ""), { href: "#/" + id, onclick: () => document.querySelector(".app").classList.remove("nav-open") }, h("span.ico", v.icon), v.title));
    });
  }

  function renderTopbar() {
    const bar = document.getElementById("topbar");
    bar.innerHTML = "";
    const c = App.conn();
    const connSel = App.select(
      App.state.conns.length ? App.state.conns.map((x) => [x.id, x.name]) : [["", "No connections"]],
      c?.id || "", { style: { width: "200px" }, title: "Active connection", onchange: (e) => { App.setActive(e.target.value); route(); } });
    const roleSel = App.select([["auto", "Role: auto"], ["anon", "Role: anon"], ["user", "Role: user session"], ["service", "Role: service / secret"], ["custom", "Role: custom token"]], App.state.prefs.role,
      { style: { width: "190px" }, title: "Which credentials requests use", onchange: (e) => App.setPref("role", e.target.value) });
    let effective = "";
    try { if (c) { App.authHeaders(); effective = App.effectiveRole(); } } catch (e) { effective = "⚠ " + e.message; }
    const s = App.session();
    bar.append(
      h("button.btn.ghost.menu-btn", { onclick: () => document.querySelector(".app").classList.toggle("nav-open"), "aria-label": "Menu" }, "☰"),
      connSel,
      c ? roleSel : null,
      c ? h("span.badge" + (effective.startsWith("⚠") ? ".red" : effective === "service" ? ".yellow" : ".green"), { title: effective }, effective.length > 40 ? effective.slice(0, 40) + "…" : effective) : null,
      h("span.spacer"),
      c ? h("a.badge" + (s ? ".blue" : ""), { href: "#/auth", style: { textDecoration: "none" } }, s ? "👤 " + (s.user?.email || s.user?.phone || (s.user?.is_anonymous ? "anonymous" : "signed in")) : "Not signed in") : null,
      h("button.btn.ghost", { title: "Toggle theme", onclick: () => { App.setPref("theme", App.state.prefs.theme === "dark" ? "light" : "dark"); applyTheme(); } }, App.state.prefs.theme === "dark" ? "☀️" : "🌙"));
  }

  function currentRoute() {
    const raw = location.hash.replace(/^#\/?/, "");
    const [name, qs] = raw.split("?");
    return { name: App.views[name] ? name : App.state.conns.length ? "data" : "connections", params: new URLSearchParams(qs || "") };
  }

  function route() {
    if (typeof cleanup === "function") { try { cleanup(); } catch {} }
    cleanup = null;
    const { name, params } = currentRoute();
    const root = document.getElementById("view");
    root.innerHTML = "";
    root.scrollTop = 0;
    document.title = App.views[name].title + " · Supabase Web Client";
    try { cleanup = App.views[name].render(root, params); }
    catch (e) { console.error(e); root.appendChild(h("div.callout.error", "View failed: " + e.message)); }
    renderNav();
  }
  App.rerender = route;

  async function boot() {
    applyTheme();
    renderTopbar();
    App.on("conns", renderTopbar);
    App.on("session", renderTopbar);
    App.on("prefs", (k) => { renderTopbar(); if (k === "role") App.toast("Requests now use role: " + App.effectiveRole(), "info", 2000); });
    App.on("active", () => { if (!/^#\/(connections)?$/.test(location.hash) && location.hash) route(); });
    window.addEventListener("hashchange", route);
    const handled = App.conn() ? await App.auth.handleRedirect() : false;
    route();
    if (handled) route();
    App.auth.startAutoRefresh();
    document.addEventListener("keydown", (e) => {
      if (e.target.matches("input, textarea, select") || e.metaKey || e.ctrlKey || e.altKey) return;
      const idx = Number(e.key);
      if (idx >= 1 && idx <= ORDER.length && !isNaN(idx)) location.hash = "#/" + ORDER[idx - 1];
    });
  }
  document.addEventListener("DOMContentLoaded", boot);
})();
