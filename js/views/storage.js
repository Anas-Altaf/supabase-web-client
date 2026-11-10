/* Storage: buckets and objects browser with upload, download, preview, signed URLs */
(function () {
  const { h } = App;
  const S = (path, opts) => App.request("storage/v1", path, opts);
  const encPath = (p) => p.split("/").map(encodeURIComponent).join("/");
  const isImg = (n) => /\.(png|jpe?g|gif|webp|svg|avif|bmp|ico)$/i.test(n);

  App.views.storage = {
    title: "Storage", icon: "🗄️", section: "Services",
    render(root, params) {
      if (!App.requireConn(root)) return;
      const st = { bucket: params.get("bucket") || "", prefix: params.get("prefix") || "", buckets: [], items: [], search: "" };
      const side = h("div.card", { style: { padding: "8px", alignSelf: "start" } });
      const main = h("div", { style: { minWidth: 0 } });
      root.append(h("div.view-head", h("div", h("h2", "Storage"), h("p", "Buckets and files via /storage/v1. Private buckets need a role with access (RLS on storage.objects)."))), h("div.split", side, main));

      const loadBuckets = async () => {
        side.innerHTML = "Loading…";
        try { st.buckets = (await S("/bucket")).data || []; }
        catch (e) { st.buckets = []; side.innerHTML = ""; side.append(h("div.callout.error.small", e.message), h("div", { style: { height: "8px" } })); }
        drawSide();
      };
      const drawSide = () => {
        side.innerHTML = "";
        const manual = App.input({ placeholder: "Bucket name ↵", onkeydown: (e) => e.key === "Enter" && e.target.value && open(e.target.value.trim(), "") });
        side.append(h("div.row", { style: { justifyContent: "space-between", padding: "4px" } }, h("h4", "Buckets"), h("button.btn.sm", { onclick: newBucket }, "+ New")), manual, h("div", { style: { height: "8px" } }));
        const list = h("div.list");
        st.buckets.forEach((b) => list.appendChild(h("div.list-item" + (b.name === st.bucket ? ".active" : ""), { onclick: () => open(b.name, "") }, b.public ? "🌐 " : "🔒 ", b.name)));
        if (!st.buckets.length) list.appendChild(h("div.muted.small", { style: { padding: "8px" } }, "No buckets visible. Listing buckets usually needs the service role."));
        side.appendChild(list);
      };

      const newBucket = (existing) => {
        const name = App.input({ value: existing?.name || "", disabled: !!existing, placeholder: "avatars" });
        const pub = h("input", { type: "checkbox", checked: !!existing?.public });
        const limit = App.input({ value: existing?.file_size_limit || "", placeholder: "e.g. 5242880 or 5MB" });
        const mimes = App.input({ value: (existing?.allowed_mime_types || []).join(", "), placeholder: "image/*, application/pdf" });
        App.modal({ title: existing ? "Bucket settings" : "New bucket", body: h("div.stack", App.field("Name", name), h("label.inline-check", pub, "Public bucket"), App.field("File size limit", limit), App.field("Allowed MIME types", mimes)),
          actions: [{ label: "Cancel" }, { label: existing ? "Save" : "Create", kind: "primary", onClick: async () => {
            const body = { id: name.value.trim(), name: name.value.trim(), public: pub.checked, file_size_limit: limit.value.trim() || null, allowed_mime_types: mimes.value.trim() ? mimes.value.split(",").map((s) => s.trim()) : null };
            if (existing) await S("/bucket/" + encodeURIComponent(existing.id), { method: "PUT", body }); else await S("/bucket", { method: "POST", body });
            App.toast(existing ? "Bucket updated" : "Bucket created", "success"); loadBuckets();
          } }] });
      };

      const open = (bucket, prefix) => {
        st.bucket = bucket; st.prefix = prefix;
        history.replaceState(null, "", `#/storage?bucket=${encodeURIComponent(bucket)}&prefix=${encodeURIComponent(prefix)}`);
        drawSide(); loadObjects();
      };

      const loadObjects = async () => {
        main.innerHTML = ""; main.appendChild(h("div.card.empty", "Loading…"));
        try {
          const r = await S("/object/list/" + encodeURIComponent(st.bucket), { method: "POST", body: { prefix: st.prefix, limit: 1000, offset: 0, sortBy: { column: "name", order: "asc" }, search: st.search || undefined } });
          st.items = r.data || [];
          drawMain();
        } catch (e) { main.innerHTML = ""; main.appendChild(h("div.callout.error", e.message)); }
      };

      const fullPath = (name) => (st.prefix ? st.prefix.replace(/\/?$/, "/") : "") + name;

      const publicUrl = (path) => `${App.conn().url}/storage/v1/object/public/${encodeURIComponent(st.bucket)}/${encPath(path)}`;
      const download = async (path) => {
        const r = await S(`/object/${encodeURIComponent(st.bucket)}/${encPath(path)}`, { raw: true });
        App.download(path.split("/").pop(), r.data);
      };
      const signed = async (path) => {
        const exp = App.input({ value: "3600", type: "number" });
        const dl = h("input", { type: "checkbox" });
        const out = h("div");
        App.modal({ title: "Signed URL · " + path, body: h("div.stack", App.field("Expires in (seconds)", exp), h("label.inline-check", dl, "Force download"), out),
          actions: [{ label: "Close" }, { label: "Create", kind: "primary", close: false, onClick: async () => {
            const r = await S(`/object/sign/${encodeURIComponent(st.bucket)}/${encPath(path)}`, { method: "POST", body: { expiresIn: Number(exp.value) } });
            const url = App.conn().url + "/storage/v1" + r.data.signedURL + (dl.checked ? "&download=" : "");
            out.replaceChildren(h("div.row", h("input", { value: url, readonly: true, style: { flex: 1 } }), h("button.btn.sm", { onclick: () => App.copy(url) }, "Copy"), h("a.btn.sm", { href: url, target: "_blank", rel: "noopener" }, "Open")));
            return false;
          } }] });
      };
      const preview = async (item, path) => {
        const body = h("div.stack.preview", "Loading…");
        App.modal({ title: path, wide: true, body, actions: [{ label: "Download", onClick: () => download(path), close: false }, { label: "Close" }] });
        try {
          const r = await S(`/object/${encodeURIComponent(st.bucket)}/${encPath(path)}`, { raw: true });
          const blob = r.data; const url = URL.createObjectURL(blob);
          body.innerHTML = "";
          if (blob.type.startsWith("image/")) body.appendChild(h("img", { src: url, alt: path }));
          else if (blob.type.startsWith("video/")) body.appendChild(h("video", { src: url, controls: true, style: { maxWidth: "100%" } }));
          else if (blob.type.startsWith("audio/")) body.appendChild(h("audio", { src: url, controls: true }));
          else if (/^text\/|json|xml|javascript|csv/.test(blob.type) && blob.size < 2e6) body.appendChild(h("pre.code", await blob.text()));
          else if (blob.type === "application/pdf") body.appendChild(h("iframe", { src: url, style: { width: "100%", height: "60vh", border: 0 } }));
          else body.appendChild(h("p.muted", `No preview for ${blob.type || "this file"} (${App.fmtBytes(blob.size)}).`));
          body.appendChild(App.jsonTree(item, 0));
        } catch (e) { body.innerHTML = ""; body.appendChild(h("div.callout.error", e.message)); }
      };
      const remove = async (paths) => {
        if (!(await App.confirm("Delete files", `Delete ${paths.length} file(s)?\n${paths.slice(0, 5).join("\n")}`))) return;
        try { await S("/object/" + encodeURIComponent(st.bucket), { method: "DELETE", body: { prefixes: paths } }); App.toast("Deleted", "success"); loadObjects(); }
        catch (e) { App.toast(e.message, "error"); }
      };
      const move = async (path, copy) => {
        const dest = App.input({ value: path });
        App.modal({ title: (copy ? "Copy " : "Move ") + path, body: App.field("Destination path", dest), actions: [{ label: "Cancel" }, { label: copy ? "Copy" : "Move", kind: "primary", onClick: async () => {
          await S("/object/" + (copy ? "copy" : "move"), { method: "POST", body: { bucketId: st.bucket, sourceKey: path, destinationKey: dest.value.trim() } });
          App.toast(copy ? "Copied" : "Moved", "success"); loadObjects();
        } }] });
      };

      const upload = async (files) => {
        const upsert = document.getElementById("st-upsert")?.checked;
        for (const f of files) {
          const path = fullPath(f.name);
          try {
            await S(`/object/${encodeURIComponent(st.bucket)}/${encPath(path)}`, { method: "POST", body: f, headers: { "Content-Type": f.type || "application/octet-stream", "x-upsert": upsert ? "true" : "false", "cache-control": "max-age=3600" } });
            App.toast("Uploaded " + f.name, "success");
          } catch (e) { App.toast(`${f.name}: ${e.message}`, "error"); }
        }
        loadObjects();
      };

      const drawMain = () => {
        main.innerHTML = "";
        const b = st.buckets.find((x) => x.name === st.bucket);
        const parts = st.prefix.split("/").filter(Boolean);
        const crumbs = h("div.crumbs", h("a", { onclick: () => open(st.bucket, "") }, "🗄 " + st.bucket),
          parts.map((p, i) => [h("span.muted", "/"), h("a", { onclick: () => open(st.bucket, parts.slice(0, i + 1).join("/") + "/") }, p)]));
        const fileInput = h("input.hidden", { type: "file", multiple: true, onchange: (e) => upload([...e.target.files]) });
        const dz = h("div.dropzone", "Drop files here or ", h("a", { href: "#", onclick: (e) => { e.preventDefault(); fileInput.click(); } }, "browse"), " · uploads to /" + st.prefix, fileInput);
        dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("over"); });
        dz.addEventListener("dragleave", () => dz.classList.remove("over"));
        dz.addEventListener("drop", (e) => { e.preventDefault(); dz.classList.remove("over"); upload([...e.dataTransfer.files]); });
        const search = App.input({ placeholder: "Search in folder ↵", value: st.search, style: { width: "200px" }, onkeydown: (e) => { if (e.key === "Enter") { st.search = e.target.value; loadObjects(); } } });

        const folders = st.items.filter((i) => i.id === null);
        const files = st.items.filter((i) => i.id !== null && i.name !== ".emptyFolderPlaceholder");
        const rows = [
          ...folders.map((f) => ({ _f: f, name: "📁 " + f.name, size: "", type: "folder", updated: "" })),
          ...files.map((f) => ({ _f: f, name: (isImg(f.name) ? "🖼 " : "📄 ") + f.name, size: App.fmtBytes(f.metadata?.size), type: f.metadata?.mimetype || "", updated: App.fmtTime(f.updated_at || f.created_at) })),
        ];
        const grid = rows.length ? App.dataGrid(rows.map(({ _f, ...r }) => r), {
          columns: [{ name: "name" }, { name: "size" }, { name: "type" }, { name: "updated" }],
          onRowClick: (r) => { const it = rows.find((x) => x.name === r.name)._f; if (it.id === null) open(st.bucket, fullPath(it.name) + "/"); else preview(it, fullPath(it.name)); },
          actions: (r) => {
            const it = rows.find((x) => x.name === r.name)._f;
            if (it.id === null) return [];
            const p = fullPath(it.name);
            return [h("button.btn.ghost.sm", { title: "Download", onclick: () => download(p).catch((e) => App.toast(e.message, "error")) }, "⬇"),
              h("button.btn.ghost.sm", { title: "Signed URL", onclick: () => signed(p) }, "🔗"),
              b?.public ? h("button.btn.ghost.sm", { title: "Copy public URL", onclick: () => App.copy(publicUrl(p)) }, "🌐") : null,
              h("button.btn.ghost.sm", { title: "Move", onclick: () => move(p, false) }, "↪"),
              h("button.btn.ghost.sm", { title: "Copy", onclick: () => move(p, true) }, "⧉"),
              h("button.btn.ghost.sm", { title: "Delete", onclick: () => remove([p]) }, "🗑")];
          },
        }) : h("div.card.empty", h("div.big", "📂"), "Empty folder");

        main.append(
          h("div.card", h("div.row", crumbs, b ? h("span.badge" + (b.public ? ".green" : ""), b.public ? "public" : "private") : null, h("span", { style: { flex: 1 } }), search,
            h("label.inline-check", h("input#st-upsert", { type: "checkbox" }), "Overwrite"),
            h("button.btn.sm", { onclick: () => { const n = App.input({ placeholder: "folder-name" }); App.modal({ title: "New folder", body: App.field("Name", n), actions: [{ label: "Cancel" }, { label: "Create", kind: "primary", onClick: async () => { await S(`/object/${encodeURIComponent(st.bucket)}/${encPath(fullPath(n.value.trim()) + "/.emptyFolderPlaceholder")}`, { method: "POST", body: new Blob([""]), headers: { "Content-Type": "text/plain" } }); loadObjects(); } }] }); } }, "+ Folder"),
            App.btn("↻", loadObjects, "sm"),
            b ? h("button.btn.sm", { onclick: () => newBucket(b) }, "Settings") : null,
            b ? h("button.btn.sm.danger", { onclick: async () => { if (await App.confirm("Empty bucket", `Remove all files in ${b.name}?`)) { try { await S(`/bucket/${encodeURIComponent(b.id)}/empty`, { method: "POST" }); App.toast("Bucket emptied", "success"); loadObjects(); } catch (e) { App.toast(e.message, "error"); } } } }, "Empty") : null,
            b ? h("button.btn.sm.danger", { onclick: async () => { if (await App.confirm("Delete bucket", `Delete bucket ${b.name}? It must be empty.`)) { try { await S(`/bucket/${encodeURIComponent(b.id)}`, { method: "DELETE" }); App.toast("Bucket deleted", "success"); st.bucket = ""; loadBuckets(); main.innerHTML = ""; } catch (e) { App.toast(e.message, "error"); } } } }, "Delete bucket") : null),
            h("div", { style: { marginTop: "12px" } }, dz)),
          h("div", { style: { height: "12px" } }), grid);
      };

      loadBuckets();
      if (st.bucket) loadObjects(); else main.appendChild(h("div.card.empty", h("div.big", "🗄️"), "Select a bucket."));
    },
  };
})();
