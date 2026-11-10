/* Realtime inspector: Postgres changes, broadcast and presence over the Phoenix websocket */
(function () {
  const { h } = App;
  App.views.realtime = {
    title: "Realtime", icon: "📡", section: "Services",
    render(root) {
      if (!App.requireConn(root)) return;
      let ws = null, hb = null, ref = 0, joinRef = null, topic = "";
      const channel = App.input({ value: "room-1", placeholder: "channel name" });
      const priv = h("input", { type: "checkbox" });
      const pgOn = h("input", { type: "checkbox", checked: true });
      const schema = App.input({ value: App.conn().schema || "public" });
      const table = App.input({ placeholder: "table (blank = all tables)" });
      const evt = App.select(["*", "INSERT", "UPDATE", "DELETE"], "*");
      const filter = App.input({ placeholder: "filter e.g. id=eq.1 (optional)" });
      const presKey = App.input({ placeholder: "presence key (optional)" });
      const bEvent = App.input({ value: "message" });
      const bPayload = h("textarea", { rows: 3, value: '{"hello":"world"}' });
      const presPayload = h("textarea", { rows: 2, value: '{"online_at":"now"}' });
      const status = h("span.badge", "disconnected");
      const log = h("div.stack", { style: { maxHeight: "55vh", overflow: "auto" } });
      const setStatus = (t, cls = "") => { status.className = "badge" + (cls ? " " + cls : ""); status.textContent = t; };
      const add = (dir, msg) => {
        log.prepend(h("div.card", { style: { padding: "8px 12px" } },
          h("div.row", h("span.badge" + (dir === "in" ? ".blue" : ".green"), dir === "in" ? "⬇ in" : "⬆ out"), h("strong.small", msg.event), h("span.muted.small", new Date().toLocaleTimeString())),
          App.jsonTree(msg.payload, 1)));
        while (log.children.length > 200) log.lastChild.remove();
      };
      const send = (event, payload, t = topic, jr = joinRef) => {
        if (!ws || ws.readyState !== 1) throw new Error("Not connected");
        const msg = { topic: t, event, payload, ref: String(++ref), join_ref: jr };
        ws.send(JSON.stringify(msg));
        if (event !== "heartbeat") add("out", msg);
      };
      const token = () => { const hd = App.authHeaders(); return hd.Authorization ? hd.Authorization.slice(7) : undefined; };
      const connect = () => {
        disconnect();
        const c = App.conn();
        const url = c.url.replace(/^http/, "ws") + "/realtime/v1/websocket?apikey=" + encodeURIComponent(App.authHeaders().apikey) + "&vsn=1.0.0";
        topic = "realtime:" + channel.value.trim();
        setStatus("connecting…", "yellow");
        ws = new WebSocket(url);
        ws.onopen = () => {
          joinRef = String(++ref);
          const config = { broadcast: { self: true, ack: false }, presence: { key: presKey.value || "" }, private: priv.checked, postgres_changes: [] };
          if (pgOn.checked) { const pc = { event: evt.value, schema: schema.value || "public" }; if (table.value) pc.table = table.value.trim(); if (filter.value) pc.filter = filter.value.trim(); config.postgres_changes.push(pc); }
          ws.send(JSON.stringify({ topic, event: "phx_join", payload: { config, access_token: token() }, ref: joinRef, join_ref: joinRef }));
          add("out", { event: "phx_join", payload: { config } });
          hb = setInterval(() => { try { send("heartbeat", {}, "phoenix", null); } catch {} }, 25000);
        };
        ws.onmessage = (e) => {
          let m; try { m = JSON.parse(e.data); } catch { return; }
          if (m.topic === "phoenix" && m.event === "phx_reply") return;
          if (m.event === "phx_reply" && m.ref === joinRef) setStatus(m.payload.status === "ok" ? "joined " + topic : "join " + m.payload.status, m.payload.status === "ok" ? "green" : "red");
          add("in", m);
        };
        ws.onclose = (e) => { setStatus("closed " + (e.code || ""), "red"); clearInterval(hb); };
        ws.onerror = () => setStatus("error", "red");
      };
      const disconnect = () => { clearInterval(hb); if (ws) { try { ws.close(); } catch {} ws = null; } setStatus("disconnected"); };
      root.append(
        h("div.view-head", h("div", h("h2", "Realtime"), h("p", "Subscribe to Postgres changes, broadcast messages and presence on a channel.")), status),
        h("div.grid.grid-2",
          h("div.card.stack", h("h3", "Channel"),
            h("div.form-grid", App.field("Channel", channel), App.field("Presence key", presKey)),
            h("label.inline-check", priv, "Private channel (requires RLS on realtime.messages)"),
            h("label.inline-check", pgOn, "Listen to Postgres changes"),
            h("div.form-grid", App.field("Schema", schema), App.field("Table", table), App.field("Event", evt), App.field("Filter", filter)),
            h("p.muted.small", "Tables must be in the supabase_realtime publication. RLS applies using the current role's token."),
            h("div.row", h("button.btn.primary", { onclick: connect }, "Connect & join"), h("button.btn", { onclick: disconnect }, "Disconnect"), h("button.btn", { onclick: () => (log.innerHTML = "") }, "Clear log"))),
          h("div.card.stack", h("h3", "Send"),
            h("div.form-grid", App.field("Broadcast event", bEvent)), App.field("Broadcast payload", bPayload),
            h("div.row", h("button.btn.primary", { onclick: () => { try { send("broadcast", { type: "broadcast", event: bEvent.value, payload: App.parseJSON(bPayload.value, {}) }); } catch (e) { App.toast(e.message, "error"); } } }, "Broadcast")),
            App.field("Presence state", presPayload),
            h("div.row",
              h("button.btn", { onclick: () => { try { send("presence", { type: "presence", event: "track", payload: App.parseJSON(presPayload.value, {}) }); } catch (e) { App.toast(e.message, "error"); } } }, "Track presence"),
              h("button.btn", { onclick: () => { try { send("presence", { type: "presence", event: "untrack" }); } catch (e) { App.toast(e.message, "error"); } } }, "Untrack")))),
        h("div.card", { style: { marginTop: "16px" } }, h("h3", "Messages"), h("div", { style: { height: "8px" } }), log));
      return disconnect;
    },
  };
})();
