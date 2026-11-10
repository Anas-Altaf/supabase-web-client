/* Table editor: browse, filter, sort, paginate, insert/upsert, edit, delete, export */
(function () {
  const { h } = App;
  const OPS = [["eq", "="], ["neq", "≠"], ["gt", ">"], ["gte", "≥"], ["lt", "<"], ["lte", "≤"], ["like", "like"], ["ilike", "ilike"], ["is", "is"], ["in", "in (a,b)"], ["cs", "contains"], ["cd", "contained by"], ["fts", "full-text"], ["plfts", "plain fts"], ["wfts", "web fts"], ["match", "regex ~"], ["imatch", "regex ~*"]];

  function coerce(val, col) {
    if (val === "") return col && !col.required ? null : "";
    const t = col?.type;
    if (t === "integer" || t === "number") { const n = Number(val); return isNaN(n) ? val : n; }
    if (t === "boolean") return val === "true" ? true : val === "false" ? false : val;
    if (t === "array" || t === "object" || col?.format === "json" || col?.format === "jsonb" || /\[\]$/.test(col?.format || "")) { try { return JSON.parse(val); } catch { return val; } }
    return val;
  }
  const toInput = (v) => (v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));

  function rowForm(table, row, isEdit) {
    const inputs = {};
    const cols = table?.columns?.length ? table.columns : Object.keys(row || {}).map((name) => ({ name }));
    const grid = h("div.form-grid");
    cols.forEach((c) => {
      let el;
      const v = row ? row[c.name] : undefined;
      if (c.enum) el = App.select([["", "— default —"], ...c.enum.map((e) => [e, e])], toInput(v));
      else if (c.type === "boolean") el = App.select([["", "— default / null —"], ["true", "true"], ["false", "false"]], toInput(v));
      else if (c.type === "object" || c.type === "array" || /json/.test(c.format || "")) el = h("textarea", { rows: 3, value: toInput(v), placeholder: c.format || "json" });
      else el = App.input({ value: toInput(v), placeholder: c.default != null ? "default: " + c.default : c.format || c.type || "" });
      inputs[c.name] = { el, col: c, initial: toInput(v) };
      grid.appendChild(App.field(h("span", c.pk ? "🔑 " : "", c.name, " ", h("span.hint", (c.format || c.type || "") + (c.required ? " · required" : ""))), el));
    });
    const read = () => {
      const out = {};
      for (const [k, { el, col, initial }] of Object.entries(inputs)) {
        if (isEdit && el.value === initial) continue;
        if (!isEdit && el.value === "") continue; // let DB defaults apply
        out[k] = coerce(el.value, col);
      }
      return out;
    };
    return { el: grid, read };
  }

  function pkFilter(table, row) {
    const pks = table?.columns?.filter((c) => c.pk).map((c) => c.name) || [];
    const keys = pks.length ? pks : row && "id" in row ? ["id"] : [];
    if (!keys.length) throw new Error("No primary key detected for this table; cannot target a single row. Use the API console instead.");
    const q = {};
    keys.forEach((k) => (q[k] = row[k] === null ? "is.null" : "eq." + row[k]));
    return q;
  }

  App.views.data = {
    title: "Table Editor", icon: "▦", section: "Database",
    render(root, params) {
      if (!App.requireConn(root)) return;
      const st = { table: params.get("table") || "", select: "*", filters: [], order: null, page: 0, size: 50, count: "exact", rows: [], total: null, last: null, tFilter: "" };
      const side = h("div.card", { style: { padding: "8px", alignSelf: "start", maxHeight: "80vh", overflow: "auto" } });
      const main = h("div", { style: { minWidth: 0 } });
      root.append(h("div.view-head", h("div", h("h2", "Table Editor"), h("p", "Browse and edit rows via PostgREST. Requests use the role selected in the top bar."))), h("div.split", side, main));

      const tables = () => App.state.schema?.tables || [];
      const drawSide = () => {
        side.innerHTML = "";
        const list = h("div.list");
        const drawList = () => {
          list.innerHTML = "";
          tables().filter((t) => t.name.toLowerCase().includes(st.tFilter)).forEach((t) =>
            list.appendChild(h("div.list-item" + (t.name === st.table ? ".active" : ""), { onclick: () => { selectTable(t.name); drawList(); } }, t.isView ? "👁 " : "▦ ", t.name)));
          if (!tables().length) list.appendChild(h("div.muted.small", { style: { padding: "8px" } }, "Schema unavailable — type a table name above."));
        };
        const manual = App.input({ placeholder: "Filter or type table name ↵", value: st.tFilter, oninput: (e) => { st.tFilter = e.target.value.toLowerCase(); drawList(); }, onkeydown: (e) => { if (e.key === "Enter" && e.target.value) { selectTable(e.target.value.trim()); drawList(); } } });
        side.append(manual, h("div", { style: { height: "8px" } }), list);
        drawList();
      };

      const selectTable = (name) => {
        st.table = name; st.filters = []; st.order = null; st.page = 0; st.select = "*";
        history.replaceState(null, "", "#/data?table=" + encodeURIComponent(name));
        drawMain(); fetchRows();
      };

      const buildQuery = () => {
        const q = { select: st.select || "*" };
        const multi = {};
        st.filters.filter((f) => f.col && f.op).forEach((f) => {
          let val = f.val;
          if (f.op === "in") val = "(" + val.replace(/^\(|\)$/g, "") + ")";
          if (f.op === "cs" || f.op === "cd") val = /^[\[{]/.test(val) ? val : "{" + val + "}";
          const v = (f.not ? "not." : "") + f.op + "." + val;
          (multi[f.col] = multi[f.col] || []).push(v);
        });
        Object.assign(q, multi);
        if (st.order) q.order = `${st.order.col}.${st.order.asc ? "asc" : "desc"}.nullslast`;
        q.offset = st.page * st.size; q.limit = st.size;
        return q;
      };

      const fetchRows = async () => {
        if (!st.table) return;
        resultBox.innerHTML = ""; gridBox.innerHTML = ""; gridBox.appendChild(h("div.card.empty", "Loading…"));
        try {
          const r = await App.request("rest/v1", "/" + encodeURIComponent(st.table), {
            query: buildQuery(), headers: { ...App.schemaHeaders("GET"), Prefer: "count=" + st.count },
          });
          st.rows = Array.isArray(r.data) ? r.data : []; st.total = r.count; st.last = r;
        } catch (e) { st.rows = []; st.total = null; st.last = null; App.renderResult(resultBox, e, { title: "Error" }); }
        drawGrid();
      };

      const filterBox = h("div.stack");
      const gridBox = h("div");
      const resultBox = h("div");
      const pager = h("div.row");
      const toolbar = h("div.row");

      const drawFilters = () => {
        filterBox.innerHTML = "";
        const cols = App.table(st.table)?.columns.map((c) => c.name) || Object.keys(st.rows[0] || {});
        st.filters.forEach((f, i) => {
          const colSel = cols.length ? App.select([["", "column…"], ...cols.map((c) => [c, c])], f.col, { onchange: (e) => (f.col = e.target.value), style: { width: "180px" } }) : App.input({ value: f.col, placeholder: "column", oninput: (e) => (f.col = e.target.value), style: { width: "180px" } });
          filterBox.appendChild(h("div.row",
            colSel,
            h("label.inline-check", h("input", { type: "checkbox", checked: f.not, onchange: (e) => (f.not = e.target.checked) }), "not"),
            App.select(OPS, f.op, { onchange: (e) => (f.op = e.target.value), style: { width: "140px" } }),
            App.input({ value: f.val, placeholder: "value (null, true, a,b…)", oninput: (e) => (f.val = e.target.value), onkeydown: (e) => e.key === "Enter" && ((st.page = 0), fetchRows()), style: { flex: "1", minWidth: "140px", width: "auto" } }),
            h("button.btn.ghost.sm", { onclick: () => { st.filters.splice(i, 1); drawFilters(); } }, "✕")));
        });
        if (st.filters.length) filterBox.appendChild(h("div.row", h("button.btn.primary.sm", { onclick: () => { st.page = 0; fetchRows(); } }, "Apply filters"), h("button.btn.sm", { onclick: () => { st.filters = []; drawFilters(); st.page = 0; fetchRows(); } }, "Clear")));
      };

      const drawGrid = () => {
        gridBox.innerHTML = "";
        const t = App.table(st.table);
        const cols = t?.columns?.length && st.select === "*" ? t.columns : null;
        const readOnly = t?.isView;
        gridBox.appendChild(App.dataGrid(st.rows, {
          columns: cols || undefined,
          sort: st.order, onSort: (col) => { st.order = st.order?.col === col ? (st.order.asc ? { col, asc: false } : null) : { col, asc: true }; fetchRows(); },
          onRowClick: (r) => openRow(r),
          actions: readOnly ? null : (r) => [h("button.btn.ghost.sm", { title: "Edit", onclick: () => editRow(r) }, "✎"), h("button.btn.ghost.sm", { title: "Delete", onclick: () => deleteRow(r) }, "🗑")],
        }));
        pager.innerHTML = "";
        const from = st.page * st.size, to = from + st.rows.length;
        const pages = st.total != null ? Math.max(1, Math.ceil(st.total / st.size)) : null;
        pager.append(
          h("span.muted.small", st.rows.length ? `Rows ${from + 1}–${to}${st.total != null ? " of " + st.total : ""}` : "No rows"),
          h("span", { style: { flex: 1 } }),
          App.select([["10", "10"], ["25", "25"], ["50", "50"], ["100", "100"], ["500", "500"], ["1000", "1000"]], String(st.size), { style: { width: "90px" }, onchange: (e) => { st.size = Number(e.target.value); st.page = 0; fetchRows(); } }),
          h("button.btn.sm", { disabled: st.page === 0, onclick: () => { st.page = 0; fetchRows(); } }, "«"),
          h("button.btn.sm", { disabled: st.page === 0, onclick: () => { st.page--; fetchRows(); } }, "‹ Prev"),
          h("span.small", pages ? `Page ${st.page + 1} / ${pages}` : `Page ${st.page + 1}`),
          h("button.btn.sm", { disabled: pages ? st.page + 1 >= pages : st.rows.length < st.size, onclick: () => { st.page++; fetchRows(); } }, "Next ›"),
          pages ? h("button.btn.sm", { disabled: st.page + 1 >= pages, onclick: () => { st.page = pages - 1; fetchRows(); } }, "»") : null);
        drawFilters();
      };

      const openRow = (r) => App.modal({ title: "Row", wide: true, body: App.jsonTree(r, 0),
        actions: [{ label: "Copy JSON", onClick: () => App.copy(JSON.stringify(r, null, 2)), close: false }, ...(App.table(st.table)?.isView ? [] : [{ label: "Edit", kind: "primary", onClick: () => setTimeout(() => editRow(r)) }]), { label: "Close" }] });

      const editRow = (r) => {
        const t = App.table(st.table);
        const form = rowForm(t, r, true);
        App.modal({ title: `Edit row in ${st.table}`, wide: true, body: form.el, actions: [{ label: "Cancel" }, { label: "Save changes", kind: "primary", onClick: async () => {
          const patch = form.read();
          if (!Object.keys(patch).length) { App.toast("No changes", "info"); return; }
          const res = await App.request("rest/v1", "/" + encodeURIComponent(st.table), { method: "PATCH", query: pkFilter(t, r), body: patch, headers: { ...App.schemaHeaders("PATCH"), Prefer: "return=representation" } });
          if (Array.isArray(res.data) && !res.data.length) App.toast("0 rows updated — check RLS policies or role.", "warn", 6000);
          else App.toast("Row updated", "success");
          fetchRows();
        } }] });
      };

      const deleteRow = async (r) => {
        const t = App.table(st.table);
        const q = pkFilter(t, r);
        if (!(await App.confirm("Delete row", `Delete the row where ${Object.entries(q).map(([k, v]) => k + " " + v).join(", ")}?`))) return;
        try {
          const res = await App.request("rest/v1", "/" + encodeURIComponent(st.table), { method: "DELETE", query: q, headers: { ...App.schemaHeaders("DELETE"), Prefer: "return=representation" } });
          if (Array.isArray(res.data) && !res.data.length) App.toast("0 rows deleted — check RLS policies or role.", "warn", 6000);
          else App.toast("Row deleted", "success");
          fetchRows();
        } catch (e) { App.toast(e.message, "error"); }
      };

      const insertRows = () => {
        const t = App.table(st.table);
        const form = rowForm(t, null, false);
        let mode = "form";
        const json = h("textarea", { rows: 10, placeholder: '[{"column": "value"}]  — object or array for bulk insert' });
        const formWrap = h("div", form.el), jsonWrap = h("div.hidden", json);
        const upsert = h("input", { type: "checkbox" });
        const ignore = h("input", { type: "checkbox" });
        const onConflict = App.input({ placeholder: "on_conflict columns (optional, e.g. id or email)" });
        const body = h("div.stack",
          App.tabs([["form", "Form"], ["json", "JSON / bulk"]], "form", (m) => { mode = m; formWrap.classList.toggle("hidden", m !== "form"); jsonWrap.classList.toggle("hidden", m !== "json"); }),
          formWrap, jsonWrap,
          h("div.row", h("label.inline-check", upsert, "Upsert (merge duplicates)"), h("label.inline-check", ignore, "Ignore duplicates"), onConflict));
        App.modal({ title: `Insert into ${st.table}`, wide: true, body, actions: [{ label: "Cancel" }, { label: "Insert", kind: "primary", onClick: async () => {
          const payload = mode === "form" ? form.read() : App.parseJSON(json.value, null);
          if (payload == null) throw new Error("Nothing to insert");
          const prefer = ["return=representation"];
          if (upsert.checked) prefer.push("resolution=merge-duplicates"); else if (ignore.checked) prefer.push("resolution=ignore-duplicates");
          if (Array.isArray(payload)) prefer.push("missing=default");
          const res = await App.request("rest/v1", "/" + encodeURIComponent(st.table), { method: "POST", body: payload, query: { on_conflict: onConflict.value.trim() || undefined }, headers: { ...App.schemaHeaders("POST"), Prefer: prefer.join(",") } });
          App.toast(`Inserted ${Array.isArray(res.data) ? res.data.length : 1} row(s)`, "success");
          fetchRows();
        } }] });
      };

      const bulkPatch = () => {
        const json = h("textarea", { rows: 6, placeholder: '{"status": "archived"}' });
        App.modal({ title: `Bulk update ${st.table}`, body: h("div.stack", h("div.callout.warn", st.filters.length ? "Applies to ALL rows matching the current filters (not just this page)." : "Add at least one filter first — PostgREST blocks unfiltered updates when safe-update is on."), App.field("Patch (JSON object)", json)),
          actions: [{ label: "Cancel" }, { label: "Update matching rows", kind: "danger", onClick: async () => {
            const q = buildQuery(); delete q.select; delete q.offset; delete q.limit; delete q.order;
            const res = await App.request("rest/v1", "/" + encodeURIComponent(st.table), { method: "PATCH", query: q, body: App.parseJSON(json.value, {}), headers: { ...App.schemaHeaders("PATCH"), Prefer: "return=representation,count=exact" } });
            App.toast(`Updated ${Array.isArray(res.data) ? res.data.length : "?"} row(s)`, "success"); fetchRows();
          } }] });
      };
      const bulkDelete = async () => {
        if (!st.filters.length) return App.toast("Add a filter first; refusing to delete every row.", "warn");
        if (!(await App.confirm("Delete matching rows", "Delete ALL rows matching the current filters? This cannot be undone."))) return;
        const q = buildQuery(); delete q.select; delete q.offset; delete q.limit; delete q.order;
        try {
          const res = await App.request("rest/v1", "/" + encodeURIComponent(st.table), { method: "DELETE", query: q, headers: { ...App.schemaHeaders("DELETE"), Prefer: "return=representation" } });
          App.toast(`Deleted ${Array.isArray(res.data) ? res.data.length : "?"} row(s)`, "success"); fetchRows();
        } catch (e) { App.toast(e.message, "error"); }
      };

      const exportAll = async (fmt) => {
        const q = buildQuery(); delete q.offset; q.limit = 10000;
        const r = await App.request("rest/v1", "/" + encodeURIComponent(st.table), { query: q, headers: App.schemaHeaders("GET") });
        const rows = r.data || [];
        if (fmt === "csv") App.download(st.table + ".csv", App.toCSV(rows), "text/csv"); else App.download(st.table + ".json", JSON.stringify(rows, null, 2));
        App.toast(`Exported ${rows.length} rows`, "success");
      };

      const copyCurl = () => {
        const url = new URL(App.conn().url + "/rest/v1/" + encodeURIComponent(st.table));
        Object.entries(buildQuery()).forEach(([k, v]) => (Array.isArray(v) ? v : [v]).forEach((x) => url.searchParams.append(k, x)));
        App.copy(App.toCurl({ method: "GET", url: url.toString(), headers: { ...App.authHeaders(), ...App.schemaHeaders("GET") } }));
      };

      const drawMain = () => {
        main.innerHTML = "";
        if (!st.table) { main.appendChild(h("div.card.empty", h("div.big", "▦"), "Select a table on the left.")); return; }
        const t = App.table(st.table);
        const selInput = App.input({ value: st.select, style: { width: "260px" }, title: "PostgREST select, e.g. *, author:users(name)", onkeydown: (e) => { if (e.key === "Enter") { st.select = e.target.value || "*"; st.page = 0; fetchRows(); } } });
        toolbar.innerHTML = "";
        toolbar.append(
          h("strong", { style: { fontSize: "16px", marginRight: "8px" } }, st.table), t?.isView ? h("span.badge", "view") : null,
          h("span", { style: { flex: 1 } }),
          h("span.small.muted", "select"), selInput,
          App.select([["exact", "count: exact"], ["planned", "count: planned"], ["estimated", "count: estimated"]], st.count, { style: { width: "150px" }, onchange: (e) => { st.count = e.target.value; fetchRows(); } }),
          h("button.btn", { onclick: () => { st.filters.push({ col: "", op: "eq", val: "", not: false }); drawFilters(); } }, "+ Filter"),
          App.btn("↻", fetchRows),
          t?.isView ? null : h("button.btn.primary", { onclick: insertRows }, "+ Insert"));
        const more = h("div.row", { style: { marginTop: "8px" } },
          App.btn("Export CSV", () => exportAll("csv"), "sm"), App.btn("Export JSON", () => exportAll("json"), "sm"),
          h("button.btn.sm", { onclick: copyCurl }, "Copy cURL"),
          t?.isView ? null : h("button.btn.sm", { onclick: bulkPatch }, "Bulk update…"),
          t?.isView ? null : h("button.btn.sm.danger", { onclick: bulkDelete }, "Delete matching…"));
        main.append(h("div.card", toolbar, more, h("div", { style: { marginTop: "8px" } }, filterBox)), h("div", { style: { height: "12px" } }), gridBox, h("div.card", { style: { marginTop: "8px", padding: "8px 12px" } }, pager), resultBox);
      };

      drawSide(); drawMain();
      App.loadSchema().then(() => { drawSide(); if (st.table) { drawMain(); drawGrid(); } }).catch((e) => App.toast(e.message, "warn", 7000));
      if (st.table) fetchRows();
    },
  };
})();
