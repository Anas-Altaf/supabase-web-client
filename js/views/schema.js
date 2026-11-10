/* Schema explorer: tables, views, columns, relationships, functions, raw OpenAPI */
(function () {
  const { h } = App;

  App.views.schema = {
    title: "Schema", icon: "🗂️", section: "Database",
    render(root) {
      if (!App.requireConn(root)) return;
      let filter = "", selected = null, mode = "tables";
      const side = h("div.card", { style: { padding: "8px", alignSelf: "start" } });
      const main = h("div");
      const status = h("div");
      root.append(
        h("div.view-head", h("div", h("h2", "Schema"), h("p", "Tables, views and functions exposed by PostgREST (schema: " + (App.conn().schema || "public") + ").")),
          h("div.row",
            App.btn("↻ Reload", () => load(true)),
            h("button.btn", { onclick: () => App.state.schema && App.download("openapi.json", JSON.stringify(App.state.schema.raw, null, 2)) }, "Download OpenAPI"))),
        status, h("div.split", side, main));

      const drawSide = () => {
        const s = App.state.schema; side.innerHTML = "";
        if (!s) return;
        const search = App.input({ placeholder: "Filter…", value: filter, oninput: (e) => { filter = e.target.value.toLowerCase(); drawList(); } });
        const tabs = App.tabs([["tables", `Tables (${s.tables.length})`], ["rpcs", `Functions (${s.rpcs.length})`]], mode, (m) => { mode = m; drawList(); });
        tabs.style.marginBottom = "8px";
        const list = h("div.list");
        const drawList = () => {
          list.innerHTML = "";
          const items = (mode === "tables" ? s.tables : s.rpcs).filter((t) => t.name.toLowerCase().includes(filter));
          if (!items.length) list.appendChild(h("div.muted.small", { style: { padding: "8px" } }, "Nothing found"));
          items.forEach((t) => list.appendChild(h("div.list-item" + (selected === t ? ".active" : ""), { onclick: () => { selected = t; drawList(); drawMain(); } },
            mode === "tables" ? (t.isView ? "👁 " : "▦ ") : "ƒ ", t.name)));
        };
        side.append(search, h("div", { style: { height: "8px" } }), tabs, list);
        drawList();
      };

      const drawMain = () => {
        main.innerHTML = "";
        const s = App.state.schema;
        if (!s) return;
        if (!selected) {
          const rels = s.tables.flatMap((t) => t.columns.filter((c) => c.fk).map((c) => ({ from: t.name, col: c.name, to: c.fk.table, toCol: c.fk.column })));
          main.append(
            h("div.grid.grid-3",
              h("div.card", h("h4", "Tables"), h("h2", String(s.tables.filter((t) => !t.isView).length))),
              h("div.card", h("h4", "Views (read-only)"), h("h2", String(s.tables.filter((t) => t.isView).length))),
              h("div.card", h("h4", "Functions"), h("h2", String(s.rpcs.length)))),
            h("div.card", { style: { marginTop: "16px" } }, h("div.card-head", h("h3", "Relationships")),
              rels.length ? App.dataGrid(rels.map((r) => ({ table: r.from, column: r.col, "→ table": r.to, "→ column": r.toCol }))) : h("p.muted", "No foreign keys detected")),
            s.info.description ? h("div.card", h("h3", "API info"), h("p.muted", s.info.description)) : null);
          return;
        }
        if (selected.columns) {
          const t = selected;
          main.append(h("div.card",
            h("div.card-head", h("div", h("h3", t.name), h("p", t.description || (t.isView ? "View / read-only" : "Table"))),
              h("div.row", t.methods.map((m) => h("span.badge", m)), h("a.btn.primary.sm", { href: "#/data?table=" + encodeURIComponent(t.name) }, "Open in editor"))),
            App.dataGrid(t.columns.map((c) => ({ column: c.name, type: c.format || c.type, pk: c.pk ? "✔" : "", required: c.required ? "✔" : "", default: c.default ?? null, references: c.fk ? `${c.fk.table}.${c.fk.column}` : "", enum: c.enum ? c.enum.join(", ") : "", note: c.description || "" })))),
            h("div.card", h("h3", "Example"), h("pre.code", { style: { marginTop: "8px" } }, App.toCurl({ method: "GET", url: `${App.conn().url}/rest/v1/${t.name}?select=*&limit=10`, headers: { apikey: "<key>", Authorization: "Bearer <token>" } }))));
        } else {
          const f = selected;
          main.append(h("div.card",
            h("div.card-head", h("div", h("h3", "ƒ " + f.name), h("p", f.description || "Postgres function")),
              h("a.btn.primary.sm", { href: "#/rpc?fn=" + encodeURIComponent(f.name) }, "Run")),
            f.params.length ? App.dataGrid(f.params.map((p) => ({ parameter: p.name, type: p.format || p.type, required: p.required ? "✔" : "" }))) : h("p.muted", "No parameters")));
        }
      };

      const load = async (force) => {
        status.innerHTML = "";
        main.innerHTML = ""; main.appendChild(h("div.card.empty", "Loading schema…"));
        try { await App.loadSchema(force); selected = null; drawSide(); drawMain(); }
        catch (e) { main.innerHTML = ""; status.appendChild(h("div.callout.error", { style: { marginBottom: "16px" } }, e.message)); }
      };
      load(false);
    },
  };
})();
