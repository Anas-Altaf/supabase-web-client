/* Raw API console: any method/path/headers/body against any Supabase service */
(function () {
  const { h } = App;
  App.consoleDraft = null; // set by history "Open in console"
  App.views.console = {
    title: "API Console", icon: "⌨️", section: "Tools",
    render(root) {
      if (!App.requireConn(root)) return;
      const d = App.consoleDraft || {}; App.consoleDraft = null;
      const method = App.select(["GET", "POST", "PATCH", "PUT", "DELETE", "HEAD", "OPTIONS"], d.method || "GET", { style: { width: "120px" } });
      const path = App.input({ value: d.path || "/rest/v1/", placeholder: "/rest/v1/table?select=*" });
      const role = App.select([["", "Use top-bar role"], ["anon", "anon / publishable"], ["user", "user session"], ["service", "service / secret"], ["custom", "custom token"]], "");
      const presets = App.select([["", "Presets…"],
        ["GET /rest/v1/", "OpenAPI spec"], ["GET /auth/v1/settings", "Auth settings"], ["GET /auth/v1/health", "Auth health"], ["GET /auth/v1/user", "Current user"],
        ["GET /storage/v1/bucket", "List buckets"], ["GET /auth/v1/admin/users", "Admin: list users"], ["GET /auth/v1/.well-known/jwks.json", "JWKS (signing keys)"],
        ["POST /rest/v1/rpc/", "RPC call"]], "", { style: { width: "180px" }, onchange: (e) => { if (!e.target.value) return; const [m, p] = e.target.value.split(" "); method.value = m; path.value = p; e.target.value = ""; } });
      const headers = h("textarea", { rows: 4, value: d.headers || "", placeholder: '{"Prefer": "return=representation", "Accept-Profile": "public"}' });
      const body = h("textarea", { rows: 8, value: d.body || "", placeholder: "Request body (JSON or text)" });
      const out = h("div");
      const send = async () => {
        const p = path.value.trim();
        const u = new URL(App.conn().url + (p.startsWith("/") ? p : "/" + p));
        const hdrs = App.parseJSON(headers.value, {});
        let b = body.value.trim();
        if (b) { try { b = JSON.parse(b); } catch { hdrs["Content-Type"] = hdrs["Content-Type"] || "text/plain"; } }
        try {
          const r = await App.request("", u.pathname, { method: method.value, query: [...u.searchParams].reduce((o, [k, v]) => ((o[k] = [...(o[k] || []), v]), o), {}), headers: hdrs, body: b === "" ? undefined : b, role: role.value || undefined });
          App.renderResult(out, r);
        } catch (e) { App.renderResult(out, e, { title: "Error" }); }
      };
      const curl = () => {
        const p = path.value.trim();
        App.copy(App.toCurl({ method: method.value, url: App.conn().url + (p.startsWith("/") ? p : "/" + p), headers: { ...App.authHeaders(role.value || undefined), ...App.parseJSON(headers.value, {}) }, body: body.value.trim() || undefined }));
      };
      path.addEventListener("keydown", (e) => e.key === "Enter" && sendBtn.click());
      const sendBtn = App.btn("Send", send, "primary");
      root.append(
        h("div.view-head", h("div", h("h2", "API Console"), h("p", "Send any request to your project. Auth headers are added automatically."))),
        h("div.card.stack",
          h("div.row", method, h("div", { style: { flex: 1, minWidth: "240px" } }, path), sendBtn),
          h("div.row", presets, role, h("button.btn.sm", { onclick: curl }, "Copy as cURL"), h("span.muted.small", "Tip: Ctrl/⌘+Enter to send")),
          h("div.form-grid", App.field("Headers (JSON)", headers), App.field("Body", body))),
        out);
      root.addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") sendBtn.click(); });
    },
  };
})();
