/* Request history */
(function () {
  const { h } = App;
  const mask = (v) => (v && v.length > 24 ? v.slice(0, 12) + "…" + v.slice(-6) : v);
  App.views.history = {
    title: "History", icon: "🕘", section: "Tools",
    render(root) {
      let q = "";
      const listBox = h("div");
      const draw = () => {
        listBox.innerHTML = "";
        const items = App.state.history.filter((e) => !q || (e.method + " " + e.url + " " + e.status).toLowerCase().includes(q));
        if (!items.length) { listBox.appendChild(h("div.card.empty", h("div.big", "🕘"), "No requests yet.")); return; }
        listBox.appendChild(App.dataGrid(items.map((e) => ({ _e: e, when: App.ago(e.time), method: e.method, status: e.status || "ERR", ms: e.ms, url: e.url.replace(App.conn()?.url || "", "") })), {
          columns: [{ name: "when" }, { name: "method" }, { name: "status" }, { name: "ms" }, { name: "url" }],
          onRowClick: (r) => details(r._e),
          actions: (r) => { const e = r._e; return [
            h("button.btn.ghost.sm", { title: "Copy cURL", onclick: () => App.copy(App.toCurl(e)) }, "cURL"),
            h("button.btn.ghost.sm", { title: "Open in console", onclick: () => toConsole(e) }, "↗")]; },
        }));
      };
      const toConsole = (e) => {
        const u = new URL(e.url);
        const { apikey, Authorization, ...rest } = e.headers || {};
        App.consoleDraft = { method: e.method, path: u.pathname + u.search, headers: Object.keys(rest).length ? JSON.stringify(rest, null, 2) : "", body: e.body && e.body !== "<binary>" ? e.body : "" };
        location.hash = "#/console";
      };
      const details = (e) => App.modal({ title: `${e.method} ${e.status || "ERR"}`, wide: true,
        body: h("div.stack", h("pre.code", e.url), h("h4", "Headers"), h("pre.code", Object.entries(e.headers || {}).map(([k, v]) => `${k}: ${/auth|apikey/i.test(k) ? mask(v) : v}`).join("\n")), e.body ? [h("h4", "Body"), h("pre.code", e.body)] : null, e.error ? h("div.callout.error", e.error) : null),
        actions: [{ label: "Copy cURL", onClick: () => App.copy(App.toCurl(e)), close: false }, { label: "Open in console", kind: "primary", onClick: () => toConsole(e) }] });
      root.append(
        h("div.view-head", h("div", h("h2", "Request history"), h("p", "Last 100 requests made from this browser.")),
          h("div.row", App.input({ placeholder: "Filter…", style: { width: "220px" }, oninput: (e) => { q = e.target.value.toLowerCase(); draw(); } }),
            h("button.btn.danger", { onclick: async () => (await App.confirm("Clear history", "Remove all logged requests?")) && App.clearHistory() }, "Clear"))),
        listBox);
      draw();
      return App.on("history", draw);
    },
  };
})();
