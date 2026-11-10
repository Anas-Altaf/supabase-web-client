/* Connections: manage projects & keys, show project overview */
(function () {
  const { h } = App;

  function connForm(conn = {}) {
    const f = {
      name: App.input({ value: conn.name || "", placeholder: "My project" }),
      url: App.input({ value: conn.url || "", placeholder: "https://<ref>.supabase.co" }),
      key: App.input({ value: conn.key || "", type: "password", placeholder: "sb_publishable_… or legacy anon JWT" }),
      serviceKey: App.input({ value: conn.serviceKey || "", type: "password", placeholder: "sb_secret_… or service_role JWT (optional)" }),
      customToken: App.input({ value: conn.customToken || "", type: "password", placeholder: "Any JWT to send as Bearer (optional)" }),
      schema: App.input({ value: conn.schema || "public", placeholder: "public" }),
    };
    const reveal = h("label.inline-check", h("input", { type: "checkbox", onchange: (e) => ["key", "serviceKey", "customToken"].forEach((k) => (f[k].type = e.target.checked ? "text" : "password")) }), "Show keys");
    const body = h("div.stack",
      h("div.form-grid", App.field("Name", f.name), App.field("Default schema", f.schema, "Exposed schema for PostgREST")),
      App.field("Project URL", f.url, "Settings → API → Project URL"),
      App.field("Public key (anon / publishable)", f.key, "Safe to use in browsers when RLS is enabled"),
      App.field("Secret key (service_role / secret)", f.serviceKey, "Bypasses RLS. Enables Admin & schema features. Stored only in this browser."),
      App.field("Custom access token", f.customToken, "Used when role = Custom"),
      reveal,
      h("div.callout.warn.small", "Keys are stored in this browser's localStorage. Never use a secret key on a shared machine."));
    const read = () => Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value.trim()]));
    return { body, read };
  }

  App.openConnModal = (conn) => {
    const form = connForm(conn);
    App.modal({
      title: conn ? "Edit connection" : "New connection", body: form.body,
      actions: [
        { label: "Cancel" },
        { label: "Save", kind: "primary", onClick: () => {
          const v = form.read();
          if (!/^https?:\/\//.test(v.url)) throw new Error("Project URL must start with http(s)://");
          if (!v.key) throw new Error("Public key is required");
          v.name = v.name || App.projectRef({ url: v.url }) || "Project";
          v.schema = v.schema || "public";
          const saved = App.upsertConn(conn ? { ...conn, ...v } : v);
          App.toast(`Saved “${saved.name}”`, "success");
        } },
      ],
    });
  };

  async function testConn(c) {
    const prev = App.state.activeId;
    if (prev !== c.id) App.setActive(c.id);
    const r = await App.request("auth/v1", "/health", { auth: false, noThrow: true });
    const r2 = await App.request("rest/v1", "/", { noThrow: true, headers: { Accept: "application/openapi+json" } });
    App.toast(`Auth: ${r.ok ? "OK" : r.status} · REST: ${r2.ok ? "OK" : r2.status}${r2.status === 401 || r2.status === 403 ? " (schema needs secret key)" : ""}`, r.ok ? "success" : "error", 6000);
  }

  function exportConns() {
    App.download("supabase-connections.json", JSON.stringify(App.state.conns.map(({ serviceKey, ...c }) => c), null, 2));
    App.toast("Exported (secret keys excluded)", "success");
  }
  function importConns() {
    const inp = h("input", { type: "file", accept: "application/json", onchange: async () => {
      try {
        const arr = JSON.parse(await inp.files[0].text());
        (Array.isArray(arr) ? arr : [arr]).forEach((c) => c.url && c.key && App.upsertConn({ name: c.name, url: c.url, key: c.key, schema: c.schema || "public", customToken: c.customToken || "" }));
        App.toast("Imported", "success");
      } catch (e) { App.toast("Import failed: " + e.message, "error"); }
    } });
    inp.click();
  }

  App.views.connections = {
    title: "Connections", icon: "🔌", section: "Project",
    render(root) {
      const draw = () => {
        root.innerHTML = "";
        root.appendChild(h("div.view-head",
          h("div", h("h2", "Connections"), h("p", "Store multiple Supabase projects and switch between them.")),
          h("div.row", h("button.btn", { onclick: importConns }, "Import"), h("button.btn", { onclick: exportConns, disabled: !App.state.conns.length }, "Export"),
            h("button.btn.primary", { onclick: () => App.openConnModal() }, "+ New connection"))));
        if (!App.state.conns.length) {
          root.appendChild(h("div.card.empty", h("div.big", "⚡"), h("h3", "Connect your first project"),
            h("p.muted", "You need your Project URL and public (anon / publishable) key from Settings → API."),
            h("button.btn.primary", { onclick: () => App.openConnModal() }, "+ New connection")));
          return;
        }
        const list = h("div.grid.grid-3");
        [...App.state.conns].sort((a, b) => (b.lastUsed || 0) - (a.lastUsed || 0)).forEach((c) => {
          const active = c.id === App.state.activeId;
          const ki = App.keyInfo(c.key), si = App.keyInfo(c.serviceKey);
          const sess = App.state.sessions[c.id];
          list.appendChild(h("div.card", { style: active ? { borderColor: "var(--brand)" } : null },
            h("div.card-head", h("div", h("h3", h("span.dot" + (active ? ".on" : ""), { style: { marginRight: "8px" } }), c.name), h("p.mono", { style: { wordBreak: "break-all" } }, c.url)),
              active ? h("span.badge.green", "active") : null),
            h("div.row", { style: { marginBottom: "12px" } },
              h("span.badge", "key: " + ki.label), c.serviceKey ? h("span.badge.yellow", "secret: " + si.label) : null,
              h("span.badge", "schema: " + (c.schema || "public")), sess ? h("span.badge.blue", "👤 " + (sess.user?.email || sess.user?.phone || "signed in")) : null),
            h("div.row",
              active ? null : h("button.btn.primary.sm", { onclick: () => { App.setActive(c.id); App.toast(`Switched to ${c.name}`, "success"); } }, "Use"),
              App.btn("Test", () => testConn(c), "sm"),
              h("button.btn.sm", { onclick: () => App.openConnModal(c) }, "Edit"),
              h("button.btn.sm", { onclick: () => { const { id, lastUsed, ...rest } = c; App.upsertConn({ ...rest, name: c.name + " (copy)" }); } }, "Duplicate"),
              h("button.btn.danger.sm", { onclick: async () => (await App.confirm("Delete connection", `Delete “${c.name}”? This also forgets its session.`)) && App.removeConn(c.id) }, "Delete"))));
        });
        root.appendChild(list);

        const c = App.conn();
        if (c) {
          const ki = App.keyInfo(c.key);
          const info = h("div.card", { style: { marginTop: "16px" } },
            h("div.card-head", h("div", h("h3", "Active project"), h("p", "Endpoints derived from your project URL"))),
            h("div.table-wrap", h("table.data", h("tbody",
              [["Project ref", App.projectRef(c)], ["REST", c.url + "/rest/v1"], ["Auth", c.url + "/auth/v1"], ["Storage", c.url + "/storage/v1"], ["Functions", c.url + "/functions/v1"], ["Realtime", c.url.replace(/^http/, "ws") + "/realtime/v1"],
               ["Public key type", ki.label + (ki.payload?.exp ? " · expires " + new Date(ki.payload.exp * 1000).toLocaleDateString() : "")]]
                .map(([k, v]) => h("tr", h("td", { style: { width: "160px" } }, h("strong", k)), h("td.mono", v)))))));
          root.appendChild(info);
        }
      };
      draw();
      return App.on("conns", draw);
    },
  };
})();
