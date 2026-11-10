/* UI kit: toasts, modals, JSON viewer, response panel, data grid, tabs, schema loader */
(function () {
  "use strict";
  const { h, esc } = App;

  /* ---------- toast ---------- */
  App.toast = (msg, type = "info", ms = 3500) => {
    let box = document.querySelector(".toasts");
    if (!box) document.body.appendChild((box = h("div.toasts")));
    const t = h("div.toast." + type, msg);
    box.appendChild(t);
    setTimeout(() => t.remove(), type === "error" ? ms * 2 : ms);
  };

  /* ---------- modal ---------- */
  App.modal = ({ title, body, actions = [], wide = false, onClose }) => {
    const close = () => { back.remove(); document.removeEventListener("keydown", onKey); onClose && onClose(); };
    const onKey = (e) => e.key === "Escape" && close();
    const foot = h("div.modal-foot", actions.map((a) => h("button.btn" + (a.kind ? "." + a.kind : ""), {
      onclick: async (e) => {
        if (!a.onClick) return close();
        const btn = e.currentTarget; btn.classList.add("loading");
        try { const r = await a.onClick(close); if (r !== false && a.close !== false) close(); }
        catch (err) { App.toast(err.message, "error"); }
        finally { btn.classList.remove("loading"); }
      },
    }, a.label)));
    const back = h("div.modal-backdrop", { onmousedown: (e) => e.target === back && close() },
      h("div.modal" + (wide ? ".wide" : ""), h("div.modal-head", h("h3", title), h("button.btn.ghost.sm", { onclick: close, "aria-label": "Close" }, "✕")),
        h("div.modal-body", body), actions.length ? foot : null));
    document.body.appendChild(back);
    document.addEventListener("keydown", onKey);
    setTimeout(() => back.querySelector("input,textarea,select")?.focus(), 30);
    return { close, el: back };
  };
  App.confirm = (title, message, { danger = true, label = "Confirm" } = {}) => new Promise((res) => {
    let ok = false;
    App.modal({ title, body: h("p", message), onClose: () => res(ok),
      actions: [{ label: "Cancel" }, { label, kind: danger ? "danger" : "primary", onClick: () => { ok = true; } }] });
  });

  /* ---------- async button helper ---------- */
  App.btn = (label, fn, cls = "") => h("button.btn" + (cls ? "." + cls.split(" ").join(".") : ""), {
    onclick: async (e) => {
      const b = e.currentTarget; if (b.classList.contains("loading")) return;
      b.classList.add("loading");
      try { await fn(e); } catch (err) { App.toast(err.message, "error"); console.error(err); }
      finally { b.classList.remove("loading"); }
    },
  }, label);

  /* ---------- form fields ---------- */
  App.field = (label, input, hint) => h("label.field", label, input, hint ? h("span.hint", hint) : null);
  App.input = (attrs = {}) => h("input", attrs);
  App.select = (options, value, attrs = {}) => h("select", attrs, options.map((o) => {
    const [v, l] = Array.isArray(o) ? o : [o, o];
    return h("option", { value: v, selected: v === value }, l);
  }));

  /* ---------- JSON viewer ---------- */
  App.jsonTree = (data, depth = 0) => {
    const wrap = h("div.json");
    const node = (v, key, d) => {
      const k = key != null ? [h("span.k", JSON.stringify(key)), h("span.p", ": ")] : [];
      if (v === null) return h("div.kv", k, h("span.z", "null"));
      if (typeof v !== "object") {
        const cls = typeof v === "string" ? "s" : typeof v === "number" ? "n" : "b";
        const txt = typeof v === "string" ? JSON.stringify(v.length > 2000 ? v.slice(0, 2000) + "…" : v) : String(v);
        return h("div.kv", k, h("span." + cls, txt));
      }
      const arr = Array.isArray(v), entries = arr ? v.map((x, i) => [i, x]) : Object.entries(v);
      if (!entries.length) return h("div.kv", k, h("span.p", arr ? "[]" : "{}"));
      const det = h("details", { open: d < 2 && entries.length < 200 },
        h("summary", k, h("span.p", arr ? `[ ${entries.length} items ]` : `{ ${entries.length} keys }`)));
      let built = false;
      const build = () => { if (built) return; built = true; entries.forEach(([kk, vv]) => det.appendChild(node(vv, arr ? null : kk, d + 1))); };
      if (det.open) build(); else det.addEventListener("toggle", build);
      return det;
    };
    wrap.appendChild(node(data, null, depth));
    return wrap;
  };

  /* ---------- response panel ---------- */
  // Renders an ApiResult (or error) into container with Table/JSON/Raw/Headers tabs
  App.renderResult = (container, result, { title = "Response", table = true } = {}) => {
    container.innerHTML = "";
    if (!result) return;
    if (result instanceof Error && !result.result) {
      container.appendChild(h("div.callout.error", { style: { marginTop: "16px" } }, result.message));
      return;
    }
    const r = result instanceof Error ? result.result : result;
    const isArr = Array.isArray(r.data) && r.data.length && typeof r.data[0] === "object";
    const views = [];
    if (table && isArr) views.push("Table");
    views.push("JSON", "Raw", "Headers");
    let current = views[0];
    const body = h("div.response-body");
    const statusCls = r.status >= 200 && r.status < 300 ? "green" : r.status >= 400 || r.status === 0 ? "red" : "yellow";
    const tabBtns = views.map((v) => h("button.btn.sm" + (v === current ? ".primary" : ".ghost"), { onclick: () => { current = v; draw(); tabBtns.forEach((b) => b.className = "btn sm " + (b.textContent === v ? "primary" : "ghost")); } }, v));
    const head = h("div.response-head",
      h("strong", title),
      h("span.badge." + statusCls, (r.status || "ERR") + " " + (r.statusText || "")),
      h("span.badge", r.ms + " ms"),
      r.count != null ? h("span.badge.blue", "count " + r.count) : null,
      Array.isArray(r.data) ? h("span.badge", r.data.length + " rows") : null,
      h("span.spacer"), ...tabBtns,
      h("button.btn.sm.ghost", { title: "Copy JSON", onclick: () => App.copy(typeof r.data === "string" ? r.data : JSON.stringify(r.data, null, 2)) }, "⧉"),
    );
    const draw = () => {
      body.innerHTML = "";
      if (current === "Table") body.appendChild(App.dataGrid(r.data));
      else if (current === "JSON") body.appendChild(r.data != null && typeof r.data === "object" ? App.jsonTree(r.data) : h("pre.code", r.data == null ? "(empty body)" : String(r.data)));
      else if (current === "Raw") body.appendChild(h("pre.code", typeof r.data === "string" ? r.data : JSON.stringify(r.data, null, 2) ?? "(empty body)"));
      else body.appendChild(h("pre.code", `${r.method} ${r.url}\n\n` + Object.entries(r.headers || {}).map(([k, v]) => `${k}: ${v}`).join("\n")));
    };
    draw();
    container.appendChild(h("div.response", head, body));
  };

  /* ---------- data grid ---------- */
  // rows: array of objects; opts: {columns:[{name,type,pk}], onRowClick, actions(row)=>[nodes], sort:{col,asc}, onSort}
  App.dataGrid = (rows, opts = {}) => {
    const cols = opts.columns || [...new Set(rows.flatMap((r) => Object.keys(r || {})))].map((name) => ({ name }));
    if (!rows.length) return h("div.empty", h("div.big", "∅"), "No rows");
    const thead = h("tr",
      opts.actions ? h("th.act", "") : null,
      cols.map((c) => h("th" + (opts.onSort ? ".sortable" : ""), { title: c.type || "", onclick: opts.onSort ? () => opts.onSort(c.name) : null },
        c.pk ? "🔑 " : c.fk ? "🔗 " : "", c.name, c.format || c.type ? h("span.type", c.format || c.type) : null,
        opts.sort && opts.sort.col === c.name ? (opts.sort.asc ? " ▲" : " ▼") : "")));
    const tbody = h("tbody", rows.map((r) => h("tr", { onclick: opts.onRowClick ? () => opts.onRowClick(r) : null, style: opts.onRowClick ? { cursor: "pointer" } : null },
      opts.actions ? h("td.act", { onclick: (e) => e.stopPropagation() }, h("div.row", { style: { flexWrap: "nowrap", gap: "2px" } }, opts.actions(r))) : null,
      cols.map((c) => {
        const v = r?.[c.name];
        if (v === null || v === undefined) return h("td.null", v === null ? "NULL" : "");
        if (typeof v === "object") return h("td.json", { title: JSON.stringify(v) }, JSON.stringify(v));
        if (typeof v === "number") return h("td.num", String(v));
        if (typeof v === "boolean") return h("td", v ? "true" : "false");
        return h("td", { title: String(v).length > 40 ? String(v) : null }, String(v));
      }))));
    return h("div.table-wrap", h("table.data", h("thead", thead), tbody));
  };

  /* ---------- tabs ---------- */
  App.tabs = (items, initial, onChange) => {
    const bar = h("div.tabs");
    const btns = items.map(([id, label]) => h("button" + (id === initial ? ".active" : ""), { type: "button", onclick: () => { btns.forEach((b) => b.classList.toggle("active", b.dataset.id === id)); onChange(id); }, "data-id": id }, label));
    btns.forEach((b) => bar.appendChild(b));
    return bar;
  };

  /* ---------- CSV ---------- */
  App.toCSV = (rows) => {
    if (!rows.length) return "";
    const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    const cell = (v) => { if (v == null) return ""; const s = typeof v === "object" ? JSON.stringify(v) : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    return [cols.join(","), ...rows.map((r) => cols.map((c) => cell(r[c])).join(","))].join("\n");
  };

  /* ---------- schema (OpenAPI) ---------- */
  function parseSpec(spec) {
    const defs = spec.definitions || spec.components?.schemas || {};
    const paths = spec.paths || {};
    const tables = [], rpcs = [];
    for (const [p, ops] of Object.entries(paths)) {
      if (p === "/") continue;
      if (p.startsWith("/rpc/")) {
        const name = p.slice(5);
        const post = ops.post || {}, get = ops.get || {};
        const bodyParam = (post.parameters || []).find((x) => x.in === "body");
        let params = [];
        const sch = bodyParam?.schema;
        if (sch?.properties) params = Object.entries(sch.properties).map(([n, s]) => ({ name: n, type: s.type, format: s.format, required: (sch.required || []).includes(n) }));
        else if (get.parameters) params = get.parameters.filter((x) => x.in === "query").map((x) => ({ name: x.name, type: x.type, format: x.format, required: x.required }));
        rpcs.push({ name, params, description: post.summary || get.summary || post.description || "", methods: Object.keys(ops) });
        continue;
      }
      const name = p.slice(1);
      const def = defs[name] || {};
      const columns = Object.entries(def.properties || {}).map(([n, s]) => {
        const d = s.description || "";
        const fk = d.match(/<fk table='([^']+)' column='([^']+)'\/>/);
        return { name: n, type: s.type, format: s.format, pk: d.includes("<pk/>"), fk: fk ? { table: fk[1], column: fk[2] } : null, required: (def.required || []).includes(n), default: s.default, enum: s.enum, maxLength: s.maxLength, description: d.replace(/<[^>]+>/g, "").replace(/Note:\s*This is a (Primary|Foreign) Key.*$/s, "").trim() };
      });
      const methods = Object.keys(ops).map((m) => m.toUpperCase());
      tables.push({ name, columns, methods, isView: !methods.includes("POST") && !methods.includes("PATCH"), description: def.description || "" });
    }
    tables.sort((a, b) => a.name.localeCompare(b.name));
    rpcs.sort((a, b) => a.name.localeCompare(b.name));
    return { tables, rpcs, info: spec.info || {}, raw: spec };
  }

  App.schemaHeaders = (method = "GET") => {
    const s = App.conn()?.schema;
    if (!s || s === "public") return {};
    return method === "GET" || method === "HEAD" ? { "Accept-Profile": s } : { "Content-Profile": s };
  };

  App.loadSchema = async (force = false) => {
    if (App.state.schema && !force) return App.state.schema;
    const c = App.conn();
    if (!c) throw new Error("No active connection");
    const headers = { Accept: "application/openapi+json", ...App.schemaHeaders("GET") };
    let r = await App.request("rest/v1", "/", { headers, noThrow: true });
    // Supabase restricts the OpenAPI root to secret/service keys on newer projects: retry with service key
    if (!r.ok && (r.status === 401 || r.status === 403) && c.serviceKey && App.effectiveRole() !== "service")
      r = await App.request("rest/v1", "/", { headers, role: "service", noThrow: true });
    if (!r.ok) throw new App.ApiError(`Could not load schema (${r.status}). ${r.data?.message || r.data?.hint || ""} ${!c.serviceKey ? "Tip: add a service_role/secret key to the connection — newer projects only expose the OpenAPI spec to secret keys." : ""}`, r);
    App.state.schema = parseSpec(r.data);
    App.emit("schema");
    return App.state.schema;
  };
  App.table = (name) => App.state.schema?.tables.find((t) => t.name === name);

  App.requireConn = (container) => {
    if (App.conn()) return true;
    container.appendChild(h("div.card.empty", h("div.big", "🔌"), h("p", "No active connection."), h("a.btn.primary", { href: "#/connections" }, "Add a connection")));
    return false;
  };

  App.esc = esc;
})();
