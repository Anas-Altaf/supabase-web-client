/* Edge Functions invoker */
(function () {
  const { h } = App;
  App.views.functions = {
    title: "Edge Functions", icon: "⚙️", section: "Services",
    render(root) {
      if (!App.requireConn(root)) return;
      const recent = JSON.parse(localStorage.getItem("sbc.fn.recent") || "[]");
      const name = App.input({ placeholder: "hello-world", list: "fn-recent", value: recent[0] || "" });
      const method = App.select(["POST", "GET", "PUT", "PATCH", "DELETE"], "POST", { style: { width: "120px" } });
      const sub = App.input({ placeholder: "/optional/sub/path?x=1" });
      const region = App.select([["", "Any region"], "us-east-1", "us-west-1", "us-west-2", "eu-west-1", "eu-west-2", "eu-west-3", "eu-central-1", "ap-south-1", "ap-southeast-1", "ap-southeast-2", "ap-northeast-1", "ap-northeast-2", "sa-east-1", "ca-central-1"], "");
      const headers = h("textarea", { rows: 3, placeholder: '{"x-custom": "value"}' });
      const body = h("textarea", { rows: 6, placeholder: '{"name": "Functions"}' });
      const out = h("div");
      const run = async () => {
        const n = name.value.trim(); if (!n) throw new Error("Function name required");
        localStorage.setItem("sbc.fn.recent", JSON.stringify([n, ...recent.filter((x) => x !== n)].slice(0, 10)));
        const extra = App.parseJSON(headers.value, {});
        if (region.value) extra["x-region"] = region.value;
        const [p, qs] = sub.value.split("?");
        let b = body.value.trim();
        if (b) { try { b = JSON.parse(b); } catch { extra["Content-Type"] = extra["Content-Type"] || "text/plain"; } }
        try {
          const r = await App.request("functions/v1", "/" + n + (p ? "/" + p.replace(/^\//, "") : ""), { method: method.value, query: Object.fromEntries(new URLSearchParams(qs || "")), body: b === "" ? undefined : b, headers: extra });
          App.renderResult(out, r, { title: "ƒ " + n });
        } catch (e) { App.renderResult(out, e, { title: "Error" }); }
      };
      root.append(
        h("div.view-head", h("div", h("h2", "Edge Functions"), h("p", "Invoke deployed functions at /functions/v1/<name> with the current role's JWT."))),
        h("div.card.stack",
          h("datalist#fn-recent", recent.map((r) => h("option", { value: r }))),
          h("div.row", h("div", { style: { flex: 1, minWidth: "200px" } }, App.field("Function", name)), App.field("Method", method), App.field("Region", region)),
          App.field("Sub-path & query", sub),
          h("div.form-grid", App.field("Headers (JSON)", headers), App.field("Body (JSON or text)", body)),
          h("div.row", App.btn("▶ Invoke", run, "primary"))),
        out);
    },
  };
})();
