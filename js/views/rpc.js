/* RPC: call Postgres functions with auto-generated parameter forms */
(function () {
  const { h } = App;
  App.views.rpc = {
    title: "Functions (RPC)", icon: "ƒ", section: "Database",
    render(root, params) {
      if (!App.requireConn(root)) return;
      const fnInput = App.input({ value: params.get("fn") || "", placeholder: "function_name", list: "rpc-list" });
      const dl = h("datalist#rpc-list");
      const method = App.select([["POST", "POST (default)"], ["GET", "GET (stable/immutable only)"]], "POST", { style: { width: "220px" } });
      const paramsBox = h("div");
      const json = h("textarea", { rows: 6, placeholder: "{}" });
      const extra = App.input({ placeholder: "select=…&order=…&limit=…  (applied to set-returning results)" });
      const count = App.select([["", "no count"], ["exact", "count=exact"]], "");
      const single = h("input", { type: "checkbox" });
      const out = h("div");
      let fields = {};

      const sync = () => {
        const f = App.state.schema?.rpcs.find((r) => r.name === fnInput.value.trim());
        paramsBox.innerHTML = ""; fields = {};
        if (!f) return;
        if (f.params.length) {
          const grid = h("div.form-grid");
          f.params.forEach((p) => { const el = App.input({ placeholder: p.format || p.type || "" }); fields[p.name] = { el, p }; grid.appendChild(App.field(h("span", p.name, " ", h("span.hint", (p.format || p.type || "") + (p.required ? " · required" : ""))), el)); });
          paramsBox.append(h("h4", { style: { margin: "8px 0" } }, "Parameters"), grid);
        } else paramsBox.appendChild(h("p.muted.small", "This function takes no parameters."));
        if (f.description) paramsBox.appendChild(h("p.muted.small", f.description));
      };
      fnInput.addEventListener("input", sync);

      const collect = () => {
        const args = App.parseJSON(json.value, {});
        for (const [k, { el, p }] of Object.entries(fields)) {
          if (el.value === "") continue;
          let v = el.value;
          if (p.type === "integer" || p.type === "number") v = Number(v);
          else if (p.type === "boolean") v = v === "true";
          else if (p.type === "object" || p.type === "array" || /json|\[\]/.test(p.format || "")) { try { v = JSON.parse(v); } catch {} }
          args[k] = v;
        }
        return args;
      };

      const run = async () => {
        const name = fnInput.value.trim();
        if (!name) throw new Error("Enter a function name");
        const args = collect();
        const m = method.value;
        const query = Object.fromEntries(new URLSearchParams(extra.value.replace(/^\?/, "")));
        const headers = { ...App.schemaHeaders(m) };
        const prefer = []; if (count.value) prefer.push("count=" + count.value);
        if (prefer.length) headers.Prefer = prefer.join(",");
        if (single.checked) headers.Accept = "application/vnd.pgrst.object+json";
        if (m === "GET") Object.entries(args).forEach(([k, v]) => (query[k] = typeof v === "object" ? JSON.stringify(v) : v));
        try {
          const r = await App.request("rest/v1", "/rpc/" + encodeURIComponent(name), { method: m, body: m === "POST" ? args : undefined, query, headers });
          App.renderResult(out, r, { title: "ƒ " + name });
        } catch (e) { App.renderResult(out, e, { title: "Error" }); }
      };

      root.append(
        h("div.view-head", h("div", h("h2", "Functions (RPC)"), h("p", "Call Postgres functions exposed at /rest/v1/rpc."))),
        h("div.card.stack",
          h("div.row", h("div", { style: { flex: 1, minWidth: "220px" } }, App.field("Function", fnInput)), App.field("Method", method)), dl,
          paramsBox,
          App.field("Arguments JSON (merged with fields above)", json),
          h("div.form-grid", App.field("Extra query", extra), App.field("Count", count)),
          h("label.inline-check", single, "Return single object (Accept: vnd.pgrst.object)"),
          h("div.row", App.btn("▶ Run", run, "primary"))),
        out);

      App.loadSchema().then((s) => { dl.innerHTML = ""; s.rpcs.forEach((r) => dl.appendChild(h("option", { value: r.name }))); sync(); }).catch(() => {});
    },
  };
})();
