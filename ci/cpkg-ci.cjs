"use strict";
var __getOwnPropNames = Object.getOwnPropertyNames;
var __commonJS = (cb, mod) => function __require() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};

// src/archive.js
var require_archive = __commonJS({
  "src/archive.js"(exports2, module2) {
    "use strict";
    var zlib2 = require("zlib");
    var MTIME = Math.floor(Date.UTC(2026, 0, 1) / 1e3);
    function octal(n, width) {
      return n.toString(8).padStart(width - 1, "0") + "\0";
    }
    function tarHeader({ name, mode, size, type, link = "" }) {
      const h = Buffer.alloc(512, 0);
      let prefix = "";
      if (Buffer.byteLength(name) > 100) {
        const cut = name.lastIndexOf("/", 154);
        if (cut <= 0 || Buffer.byteLength(name.slice(cut + 1)) > 100) {
          throw new Error(`Path too long for ustar: ${name}`);
        }
        prefix = name.slice(0, cut);
        name = name.slice(cut + 1);
      }
      h.write(name, 0, 100, "utf8");
      h.write(octal(mode, 8), 100, "ascii");
      h.write(octal(0, 8), 108, "ascii");
      h.write(octal(0, 8), 116, "ascii");
      h.write(octal(size, 12), 124, "ascii");
      h.write(octal(MTIME, 12), 136, "ascii");
      h.write("        ", 148, "ascii");
      h.write(type, 156, "ascii");
      if (link) h.write(link, 157, 100, "utf8");
      h.write("ustar\0", 257, "ascii");
      h.write("00", 263, "ascii");
      h.write("root", 265, "ascii");
      h.write("root", 297, "ascii");
      h.write(prefix, 345, 155, "utf8");
      let sum = 0;
      for (const b of h) sum += b;
      h.write(octal(sum, 7) + " ", 148, "ascii");
      return h;
    }
    function tar(entries) {
      const dirs = /* @__PURE__ */ new Set();
      const files = [];
      for (const e of entries) {
        const clean = e.path.replace(/^\.?\/+/, "");
        const parts = clean.split("/");
        for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join("/"));
        if (e.dir) {
          dirs.add(clean.replace(/\/+$/, ""));
          continue;
        }
        if (e.link) files.push({ path: clean, link: e.link });
        else files.push({ path: clean, data: Buffer.from(e.data), mode: e.mode ?? 420 });
      }
      const out = [];
      for (const d of [...dirs].sort()) {
        out.push(tarHeader({ name: `./${d}/`, mode: 493, size: 0, type: "5" }));
      }
      for (const f of files.sort((a, b) => a.path.localeCompare(b.path))) {
        if (f.link) {
          out.push(tarHeader({ name: `./${f.path}`, mode: 511, size: 0, type: "2", link: f.link }));
          continue;
        }
        out.push(tarHeader({ name: `./${f.path}`, mode: f.mode, size: f.data.length, type: "0" }));
        out.push(f.data);
        const pad = (512 - f.data.length % 512) % 512;
        if (pad) out.push(Buffer.alloc(pad, 0));
      }
      out.push(Buffer.alloc(1024, 0));
      return Buffer.concat(out);
    }
    function gzip(buf) {
      return zlib2.gzipSync(buf, { level: 9 });
    }
    function ar(members) {
      const out = [Buffer.from("!<arch>\n", "ascii")];
      for (const m of members) {
        const data = Buffer.from(m.data);
        const hdr = m.name.padEnd(16, " ") + String(MTIME).padEnd(12, " ") + "0".padEnd(6, " ") + "0".padEnd(6, " ") + "100644".padEnd(8, " ") + String(data.length).padEnd(10, " ") + "`\n";
        if (hdr.length !== 60) throw new Error("bad ar header");
        out.push(Buffer.from(hdr, "ascii"), data);
        if (data.length % 2) out.push(Buffer.from("\n"));
      }
      return Buffer.concat(out);
    }
    var TYPES = { "0": "file", "\0": "file", "7": "file", "1": "hardlink", "2": "symlink", "3": "char", "4": "block", "5": "dir", "6": "fifo" };
    function cstr(buf, off, len) {
      const b = buf.subarray(off, off + len);
      const z = b.indexOf(0);
      return (z < 0 ? b : b.subarray(0, z)).toString("utf8");
    }
    function num(buf, off, len) {
      const t = cstr(buf, off, len).trim();
      return t ? parseInt(t, 8) : 0;
    }
    function untar(buf) {
      const out = [];
      let off = 0;
      let longName = null, longLink = null, pax = {};
      while (off + 512 <= buf.length) {
        const h = buf.subarray(off, off + 512);
        if (h.every((b) => b === 0)) break;
        const size = num(h, 124, 12);
        const typeflag = String.fromCharCode(h[156] || 48);
        const data = buf.subarray(off + 512, off + 512 + size);
        off += 512 + Math.ceil(size / 512) * 512;
        if (typeflag === "L") {
          longName = cstr(data, 0, data.length);
          continue;
        }
        if (typeflag === "K") {
          longLink = cstr(data, 0, data.length);
          continue;
        }
        if (typeflag === "x" || typeflag === "g") {
          if (typeflag === "x") {
            pax = {};
            for (const rec of data.toString("utf8").split("\n")) {
              const m = rec.match(/^\d+ ([^=]+)=(.*)$/);
              if (m) pax[m[1]] = m[2];
            }
          }
          continue;
        }
        const prefix = cstr(h, 345, 155);
        let name = pax.path || longName || (prefix ? `${prefix}/${cstr(h, 0, 100)}` : cstr(h, 0, 100));
        const link = pax.linkpath || longLink || cstr(h, 157, 100);
        longName = longLink = null;
        pax = {};
        const type = TYPES[typeflag] || `unknown(${typeflag})`;
        name = name.replace(/^\.\//, "").replace(/^\/+/, "").replace(/\/+$/, "");
        if (name === "" || name === ".") continue;
        out.push({ path: name, type, mode: num(h, 100, 8), size, link: type === "symlink" || type === "hardlink" ? link : "", data: type === "file" ? Buffer.from(data) : null });
      }
      return out;
    }
    function gunzip(buf) {
      return zlib2.gunzipSync(buf);
    }
    function unar(buf) {
      if (buf.subarray(0, 8).toString("latin1") !== "!<arch>\n") throw new Error('not an ar archive (an .ipk starts with "!<arch>")');
      const out = [];
      let off = 8;
      while (off + 60 <= buf.length) {
        const hdr = buf.subarray(off, off + 60).toString("latin1");
        const name = hdr.slice(0, 16).trim().replace(/\/$/, "");
        const size = parseInt(hdr.slice(48, 58).trim(), 10);
        if (Number.isNaN(size)) throw new Error("damaged ar archive");
        out.push({ name, data: buf.subarray(off + 60, off + 60 + size) });
        off += 60 + size + size % 2;
      }
      return out;
    }
    module2.exports = { tar, gzip, ar, untar, gunzip, unar };
  }
});

// src/cpkg.js
var require_cpkg = __commonJS({
  "src/cpkg.js"(exports2, module2) {
    "use strict";
    var crypto2 = require("crypto");
    var fs2 = require("fs");
    var path2 = require("path");
    var { tar, gzip, ar } = require_archive();
    var FIELD_ORDER = [
      "Package",
      "Version",
      "Depends",
      "Pre-Depends",
      "Recommends",
      "Suggests",
      "Provides",
      "Conflicts",
      "Breaks",
      "Replaces",
      "Section",
      "Architecture",
      "Maintainer",
      "Installed-Size",
      "Description"
    ];
    function controlText(fields) {
      const keys = Object.keys(fields).filter((k) => fields[k] !== void 0 && fields[k] !== "");
      keys.sort((a, b) => {
        const ia = FIELD_ORDER.indexOf(a), ib = FIELD_ORDER.indexOf(b);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
      });
      return keys.map((k) => {
        const v = String(fields[k]);
        return `${k}: ${v.split("\n").map((l, i) => i ? ` ${l || "."}` : l).join("\n")}`;
      }).join("\n") + "\n";
    }
    function buildCpkg(pkg) {
      const dataEntries = Object.entries(pkg.files || {}).map(
        ([p, v]) => typeof v === "string" || Buffer.isBuffer(v) ? { path: p, data: v, mode: /(^|\/)s?bin\//.test(p) ? 493 : 420 } : v.link ? { path: p, link: v.link } : { path: p, data: v.data, mode: v.mode ?? 420 }
      );
      const installedSize = Math.ceil(
        dataEntries.reduce((n, e) => n + (e.link ? 0 : Buffer.byteLength(e.data)), 0) / 1024
      );
      const control = {
        Architecture: "all",
        Maintainer: "opkg-testbed <noreply@example.invalid>",
        Section: "test",
        ...pkg.control,
        "Installed-Size": String(installedSize)
      };
      const controlEntries = [{ path: "control", data: controlText(control), mode: 420 }];
      for (const [name, body] of Object.entries(pkg.scripts || {})) {
        controlEntries.push({ path: name, data: body.startsWith("#!") ? body : `#!/bin/sh
${body}`, mode: 493 });
      }
      if (pkg.conffiles?.length) {
        controlEntries.push({ path: "conffiles", data: pkg.conffiles.join("\n") + "\n", mode: 420 });
      }
      const cpkg = ar([
        { name: "debian-binary", data: "2.0\n" },
        { name: "control.tar.gz", data: gzip(tar(controlEntries)) },
        { name: "data.tar.gz", data: gzip(tar(dataEntries)) }
      ]);
      return { control, cpkg, fileName: `${control.Package}_${control.Version}_${control.Architecture}.cpkg` };
    }
    function hash(alg, buf) {
      return crypto2.createHash(alg).update(buf).digest("hex");
    }
    function buildFeed(pkgDefs) {
      const files = /* @__PURE__ */ new Map();
      const stanzas = [];
      for (const def of pkgDefs) {
        const { control, cpkg, fileName } = buildCpkg(def);
        files.set(fileName, cpkg);
        stanzas.push(
          controlText({
            ...control,
            Filename: fileName,
            Size: String(cpkg.length),
            MD5Sum: hash("md5", cpkg),
            SHA256sum: hash("sha256", cpkg)
          })
        );
      }
      const packages = Buffer.from(stanzas.join("\n"));
      files.set("Packages", packages);
      files.set("Packages.gz", gzip(packages));
      return { files };
    }
    function writeFeed(dir, feed) {
      fs2.mkdirSync(dir, { recursive: true });
      for (const [name, buf] of feed.files) fs2.writeFileSync(path2.join(dir, name), buf);
    }
    module2.exports = { buildCpkg, buildFeed, writeFeed, controlText };
  }
});

// src/package.js
var require_package = __commonJS({
  "src/package.js"(exports2, module2) {
    "use strict";
    var fs2 = require("fs");
    var path2 = require("path");
    var { untar, gunzip, unar, tar, gzip, ar } = require_archive();
    var { controlText } = require_cpkg();
    var ARCHES = ["all", "classic-armv7"];
    var SECTIONS = ["cores", "emulators", "themes", "ui", "tools", "system", "content", "games"];
    var RESTARTS = ["none", "ui", "console"];
    var EXT = ".cpkg";
    var PKG_FILE = /\.(cpkg|ipk)$/i;
    function packageFiles(dir) {
      const all = fs2.readdirSync(dir).filter((f) => PKG_FILE.test(f)).sort();
      const stem = (f) => f.replace(PKG_FILE, "").toLowerCase();
      const own = new Set(all.filter((f) => /\.cpkg$/i.test(f)).map(stem));
      return all.filter((f) => /\.cpkg$/i.test(f) || !own.has(stem(f)));
    }
    var SCRIPTS2 = ["preinst", "postinst", "prerm", "postrm"];
    var CONSOLE_TYPES = {
      "nes-usa": "nes",
      "nes-eur": "nes",
      "nes-jpn": "nes",
      "hvcj-jpn": "nes",
      "snes-usa": "snes",
      "snes-eur": "snes",
      "snes-jpn": "snes",
      "md-usa": "md",
      "md-eur": "md",
      "md-jpn": "md",
      "md-asia": "md"
    };
    var FAMILIES = ["nes", "snes", "md"];
    function parseControl(text) {
      const fields = {};
      let last = null;
      for (const line of String(text).replace(/\r\n/g, "\n").split("\n")) {
        if (/^\s/.test(line) && last) {
          const v = line.replace(/^\s/, "");
          fields[last] += "\n" + (v === "." ? "" : v);
        } else {
          const m = line.match(/^([A-Za-z0-9][A-Za-z0-9-]*):\s?(.*)$/);
          if (m) {
            last = m[1];
            fields[last] = m[2];
          }
        }
      }
      return fields;
    }
    function depNames(value) {
      return String(value || "").split(",").flatMap((alt) => alt.split("|")).map((d) => d.trim().split(/[\s(]/)[0]).filter(Boolean);
    }
    function readCpkg(buf, fileName = "package") {
      const problems = [];
      let members;
      try {
        members = unar(buf);
      } catch (e) {
        throw new Error(`${fileName}: ${e.message}`);
      }
      const names = members.map((m) => m.name);
      const want = ["debian-binary", "control.tar.gz", "data.tar.gz"];
      if (names.join(",") !== want.join(",")) {
        const comp = names.find((n) => /\.(xz|bz2|zst|lzma)$/.test(n));
        problems.push({
          level: "error",
          text: comp ? `${fileName} is compressed with ${comp.split(".").pop()}; the console's opkg reads gzip only` : `${fileName} must hold debian-binary, control.tar.gz and data.tar.gz in that order (it holds ${names.join(", ")})`
        });
      }
      const get = (n) => members.find((m) => m.name === n);
      if (!get("control.tar.gz") || !get("data.tar.gz")) {
        return { control: {}, controlFiles: {}, data: [], problems, size: buf.length };
      }
      const controlEntries = untar(gunzip(get("control.tar.gz").data));
      const controlFiles = {};
      for (const e of controlEntries) if (e.type === "file") controlFiles[e.path] = e.data;
      if (!controlFiles.control) throw new Error(`${fileName}: control.tar.gz has no control file`);
      const control = parseControl(controlFiles.control.toString("utf8"));
      const data = untar(gunzip(get("data.tar.gz").data));
      return { control, controlFiles, data, problems, size: buf.length };
    }
    function isContent(control) {
      return (control.Section || "").trim() === "content";
    }
    function checkPackage(pkg) {
      const c = pkg.control;
      const out = [...pkg.problems || []];
      const err = (text) => out.push({ level: "error", text });
      const warn = (text) => out.push({ level: "warning", text });
      const name = c.Package || "";
      for (const f of ["Package", "Version", "Architecture", "Description"]) if (!c[f]) err(`no ${f} field`);
      if (name && !/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/.test(name)) err(`Package "${name}" may use only lowercase letters, digits, hyphens and dots`);
      else if (name && !name.includes(".") && !name.startsWith("console-")) warn(`Package "${name}" has no namespace (expected author.name); names without a dot are reserved for the console base`);
      if (c.Version && !/^(\d+:)?[0-9][A-Za-z0-9.+~-]*$/.test(c.Version)) err(`Version "${c.Version}" doesn't follow Debian version rules`);
      if (c.Architecture && !ARCHES.includes(c.Architecture)) err(`Architecture "${c.Architecture}" must be all or classic-armv7`);
      for (const f of ["Maintainer", "Section", "License", "Console"]) if (!c[f]) warn(`no ${f} field`);
      if (name.startsWith("unknown.")) warn(`Package "${name}" is in the "unknown" namespace: its author isn't known`);
      if (pkg.controlFiles && !isContent(c) && !Object.keys(pkg.controlFiles).some((k) => k.replace(/^\.\//, "") === "readme.md")) warn("no readme (CONTROL/readme.md); build adds one made from the control fields");
      if (c.Section && !SECTIONS.includes(c.Section)) warn(`Section "${c.Section}" isn't one of ${SECTIONS.join(", ")}`);
      if (c.Restart && !RESTARTS.includes(c.Restart)) err(`Restart "${c.Restart}" must be none, ui or console`);
      if (c["Install-Location"] && c["Install-Location"] !== "internal") err("Install-Location may only be internal");
      if (c.Console) {
        for (const v of c.Console.split(",").map((s) => s.trim())) {
          if (v !== "all" && !CONSOLE_TYPES[v] && !FAMILIES.includes(v)) err(`Console "${v}" is not a console type or family`);
        }
      }
      const content = isContent(c);
      for (const e of pkg.data || []) {
        const p = "/" + e.path;
        if (e.path.split("/").includes("..")) {
          err(`${p}: ".." in a path`);
          continue;
        }
        if (["hardlink", "char", "block", "fifo"].includes(e.type) || e.type.startsWith("unknown")) err(`${p}: ${e.type} entries are not allowed`);
        if (e.type !== "symlink" && e.mode & 3072) err(`${p}: setuid and setgid bits are not allowed`);
        if (content) {
          if (e.type === "symlink") err(`${p}: content packages can't hold links (FAT32 and NTFS drives can't store them)`);
          const prefix = `content/${name}`;
          if (e.path !== "content" && e.path !== prefix && !e.path.startsWith(prefix + "/")) err(`${p}: content packages may only hold files under /${prefix}/`);
        }
      }
      if (content) {
        for (const s of SCRIPTS2) if (pkg.controlFiles?.[s]) err(`content packages can't have a ${s} script`);
      }
      for (const s of SCRIPTS2) {
        const body = pkg.controlFiles?.[s];
        if (body && /\r\n/.test(body.toString("latin1"))) err(`${s} has Windows (CRLF) line endings; /bin/sh would fail`);
      }
      return out;
    }
    function installedPaths(pkg) {
      return (pkg.data || []).filter((e) => e.type !== "dir").map((e) => "/" + e.path);
    }
    function consoleDepends(consoleField) {
      const parts = String(consoleField || "all").split(",").map((s) => s.trim()).filter(Boolean);
      if (parts.includes("all")) return "";
      return parts.map((p) => FAMILIES.includes(p) ? `console-family-${p}` : `console-${p}`).join(" | ");
    }
    function addDepends(control, dep) {
      if (!dep) return control;
      const existing = control.Depends ? depNames(control.Depends) : [];
      if (depNames(dep).every((d) => existing.includes(d))) return control;
      return { ...control, Depends: control.Depends ? `${control.Depends}, ${dep}` : dep };
    }
    function walk(dir, rel = "") {
      const out = [];
      for (const ent of fs2.readdirSync(path2.join(dir, rel), { withFileTypes: true })) {
        const r = rel ? `${rel}/${ent.name}` : ent.name;
        const full = path2.join(dir, r);
        const st = fs2.lstatSync(full);
        if (st.isSymbolicLink()) out.push({ path: r, link: fs2.readlinkSync(full) });
        else if (st.isDirectory()) {
          const inside = walk(dir, r);
          out.push(...inside.length ? inside : [{ path: r, dir: true }]);
        } else if (st.isFile()) out.push({ path: r, data: fs2.readFileSync(full), mode: st.mode & 511 });
      }
      return out;
    }
    var EXEC_DIRS = /^(bin|sbin|usr\/bin|usr\/sbin|usr\/lib\/console|etc\/init\.d|etc\/console\/boot\.d)\//;
    function makeCpkg(control, controlFiles, entries) {
      const size = Math.ceil(entries.reduce((n, e) => n + (e.data ? e.data.length : 0), 0) / 1024);
      const ctl = { ...control, "Installed-Size": String(size) };
      const ctlEntries = [{ path: "control", data: controlText(ctl), mode: 420 }];
      for (const [n, body] of Object.entries(controlFiles)) {
        ctlEntries.push({ path: n, data: body, mode: SCRIPTS2.includes(n) ? 493 : 420 });
      }
      const cpkg = ar([
        { name: "debian-binary", data: "2.0\n" },
        { name: "control.tar.gz", data: gzip(tar(ctlEntries)) },
        { name: "data.tar.gz", data: gzip(tar(entries)) }
      ]);
      return { control: ctl, cpkg, fileName: `${ctl.Package}_${ctl.Version}_${ctl.Architecture}${EXT}` };
    }
    var README_FIELDS = ["Name", "Creator", "Category", "Version", "Console", "License", "Homepage"];
    function readmeText(fields, body = "") {
      const keys = [...README_FIELDS, ...Object.keys(fields).filter((k) => !README_FIELDS.includes(k))];
      const lines = keys.map((k) => `${k}: ${fields[k] == null ? "" : String(fields[k]).replace(/\s*\n\s*/g, " ")}`.trimEnd());
      const text = String(body || "").trim();
      return `---
${lines.join("\n")}
---
${text ? `
${text}
` : ""}`;
    }
    function readmeFromControl(c) {
      const desc = String(c.Description || "").split("\n");
      return readmeText({
        Name: c["Display-Name"] || "",
        Creator: c.Creator || "",
        Category: c.Section || "",
        Version: c.Version || "1.0.0",
        Console: c.Console || "",
        License: c.License || "",
        Homepage: c.Homepage || ""
      }, desc.slice(1).join("\n").trim() || desc[0]);
    }
    function buildFolder(dir, opts = {}) {
      const ctlDir = path2.join(dir, "CONTROL");
      const ctlPath = path2.join(ctlDir, "control");
      if (!fs2.existsSync(ctlPath)) throw new Error(`${dir} has no CONTROL/control file`);
      const control = parseControl(fs2.readFileSync(ctlPath, "utf8"));
      let localVersion = false;
      if (opts.localNames && opts.localNames.has(control.Package) && control.Version && !/~local/.test(control.Version)) {
        control.Version = `${control.Version}~local`;
        localVersion = true;
      }
      const controlFiles = {};
      for (const n of [...SCRIPTS2, "conffiles"]) {
        const f = path2.join(ctlDir, n);
        if (fs2.existsSync(f)) {
          let body = fs2.readFileSync(f, "utf8").replace(/\r\n/g, "\n");
          if (SCRIPTS2.includes(n) && !body.startsWith("#!")) body = `#!/bin/sh
${body}`;
          controlFiles[n] = body;
        }
      }
      const readmePath = path2.join(ctlDir, "readme.md");
      let addedReadme = false;
      if (!fs2.existsSync(readmePath)) {
        fs2.writeFileSync(readmePath, readmeFromControl(control));
        addedReadme = true;
      }
      controlFiles["readme.md"] = fs2.readFileSync(readmePath, "utf8").replace(/\r\n/g, "\n");
      let entries = walk(dir).filter((e) => e.path !== "CONTROL" && !e.path.startsWith("CONTROL/"));
      const linksFile = path2.join(ctlDir, "symlinks");
      if (fs2.existsSync(linksFile)) {
        for (const line of fs2.readFileSync(linksFile, "utf8").split(/\r?\n/)) {
          const m = line.match(/^\s*(.+?)\s+->\s+(.+?)\s*$/);
          if (!m) continue;
          const p = m[1].replace(/^\/+/, "");
          entries = entries.filter((e) => e.path !== p);
          entries.push({ path: p, link: m[2] });
        }
      }
      const dirsFile = path2.join(ctlDir, "dirs");
      if (fs2.existsSync(dirsFile)) {
        for (const line of fs2.readFileSync(dirsFile, "utf8").split(/\r?\n/)) {
          const p = line.trim().replace(/^\/+|\/+$/g, "");
          if (p && !entries.some((e) => e.path === p || e.path.startsWith(p + "/"))) entries.push({ path: p, dir: true });
        }
      }
      const modesFile = path2.join(ctlDir, "modes");
      const execs = new Set(fs2.existsSync(modesFile) ? fs2.readFileSync(modesFile, "utf8").split(/\r?\n/).map((l) => l.trim().replace(/^\/+/, "")).filter(Boolean) : []);
      const looksExec = (d) => d && d.length >= 4 && (d[0] === 127 && d[1] === 69 && d[2] === 76 && d[3] === 70 || d[0] === 35 && d[1] === 33);
      entries = entries.map((e) => e.link || e.dir || !(EXEC_DIRS.test(e.path) || execs.has(e.path) || looksExec(e.data)) ? e : { ...e, mode: e.mode | 493 });
      const dataPaths = String(control["Data-Paths"] || "").split("\n").map((s) => s.trim()).filter(Boolean);
      delete control["Data-Paths"];
      let main2 = { ...control };
      main2 = addDepends(main2, consoleDepends(control.Console));
      const out = [];
      if (dataPaths.length) {
        const cname = `${control.Package}-content`;
        const moved = [];
        for (const dp of dataPaths) {
          const rel = dp.replace(/^\/+/, "").replace(/\/+$/, "");
          const inside = entries.filter((e) => e.path === rel || e.path.startsWith(rel + "/"));
          if (!inside.length) throw new Error(`Data-Paths: ${dp} has no files in ${dir}`);
          if (inside.some((e) => e.link)) throw new Error(`Data-Paths: ${dp} holds links; content can only be plain files`);
          for (const e of inside) moved.push({ path: `content/${cname}/${e.path}`, data: e.data, mode: 420 });
          entries = entries.filter((e) => !inside.includes(e));
          entries.push({ path: rel, link: `/var/content/${cname}/${rel}` });
        }
        const contentControl = addDepends({
          Package: cname,
          Version: control.Version,
          Architecture: "all",
          Maintainer: control.Maintainer,
          Description: `Content for ${control.Package}
Data files that can live on a USB drive or SD card.`,
          Section: "content",
          License: control.License,
          Console: control.Console,
          ...control["Display-Name"] ? { "Display-Name": `${control["Display-Name"]} (content)` } : {},
          ...control.Creator ? { Creator: control.Creator } : {}
        }, consoleDepends(control.Console));
        out.push(makeCpkg(contentControl, {}, moved));
        const rec = `${cname} (= ${control.Version})`;
        main2.Recommends = main2.Recommends ? `${main2.Recommends}, ${rec}` : rec;
      }
      out.unshift({ ...makeCpkg(main2, controlFiles, entries), addedReadme, localVersion });
      return out;
    }
    module2.exports = {
      EXT,
      PKG_FILE,
      packageFiles,
      ARCHES,
      SECTIONS,
      CONSOLE_TYPES,
      FAMILIES,
      parseControl,
      depNames,
      readCpkg,
      checkPackage,
      isContent,
      installedPaths,
      consoleDepends,
      addDepends,
      makeCpkg,
      buildFolder,
      readmeText,
      readmeFromControl,
      README_FIELDS
    };
  }
});

// src/policy.js
var require_policy = __commonJS({
  "src/policy.js"(exports2, module2) {
    "use strict";
    var ALLOWED_MOUNTS = ["/", "/var/lib"];
    var ALWAYS_REFUSED = [
      ["/media", "the external storage mount point (drive content goes through a drive dest)"],
      ["/tmp", "a RAM disk (lost at reboot)"],
      ["/run", "a RAM disk (lost at reboot)"],
      ["/dev", "device files"],
      ["/proc", "a virtual filesystem"],
      ["/sys", "a virtual filesystem"],
      ["/newroot", "the stock firmware (read-only)"],
      ["/var/squashfs", "the stock firmware (read-only)"]
    ];
    function parseMounts(text) {
      const unescape = (s) => s.replace(/\\(\d{3})/g, (_, o) => String.fromCharCode(parseInt(o, 8)));
      return text.split("\n").map((l) => l.trim().split(/\s+/)).filter((f) => f.length >= 4).map(([device, p, type, options]) => ({ device, path: unescape(p), type, options }));
    }
    function under(p, mount) {
      return mount === "/" || p === mount || p.startsWith(mount + "/");
    }
    function mountFor(p, mounts) {
      let best = null;
      for (const m of mounts) {
        if (!under(p, m.path)) continue;
        if (!best || m.path.length >= best.path.length) best = m;
      }
      return best;
    }
    function rootOverlay(mounts) {
      const roots = mounts.filter((m) => m.path === "/");
      const ov = roots.reverse().find((m) => /overlay/.test(m.type));
      if (!ov) return null;
      const opt = (k) => (ov.options.match(new RegExp(`(?:^|,)${k}=([^,]+)`)) || [])[1];
      return { upper: opt("upperdir"), lower: opt("lowerdir") };
    }
    function checkPaths2(paths, mounts) {
      const bad = [];
      for (const raw of paths) {
        const p = "/" + raw.replace(/^\.?\/+/, "");
        const fixed = ALWAYS_REFUSED.find(([prefix]) => under(p, prefix));
        if (fixed) {
          bad.push({ path: p, mount: fixed[0], reason: `${p} is inside ${fixed[0]}, which is ${fixed[1]}` });
          continue;
        }
        if (under(p, "/var") && !under(p, "/var/lib")) {
          bad.push({ path: p, mount: "/var", reason: `${p} is in /var outside /var/lib, which is a RAM disk (lost at reboot)` });
          continue;
        }
        const m = mountFor(p, mounts);
        if (!m || ALLOWED_MOUNTS.includes(m.path)) continue;
        const what = m.type === "tmpfs" ? "a RAM disk (lost at reboot)" : m.path === "/media" ? "external storage" : `a separate ${m.type} mount (${m.device})`;
        bad.push({ path: p, mount: m.path, reason: `${p} is inside ${m.path}, which is ${what}` });
      }
      return bad;
    }
    module2.exports = { parseMounts, mountFor, rootOverlay, checkPaths: checkPaths2, ALLOWED_MOUNTS, ALWAYS_REFUSED };
  }
});

// src/target.js
var require_target = __commonJS({
  "src/target.js"(exports2, module2) {
    "use strict";
    var { parseMounts } = require_policy();
    var { tar } = require_archive();
    var { CONSOLE_TYPES } = require_package();
    var TOOL = "/var/lib/cpkg-installer";
    var OLD_TOOL = "/var/lib/ipk-installer";
    var ORIGINS = "/var/lib/opkg/cpkg-installer.origins";
    var OLD_ORIGINS = "/var/lib/opkg/ipk-installer.origins";
    var CONTENT = "/var/lib/packages";
    var FEED = `${CONTENT}/feed`;
    var DB = "/var/lib/opkg";
    function q(s) {
      return `'${String(s).replace(/'/g, `'\\''`)}'`;
    }
    function parseStatus(text) {
      const pkgs = {};
      for (const block of String(text || "").split(/\n\s*\n/)) {
        const f = {};
        for (const line of block.split("\n")) {
          const m = line.match(/^([\w-]+):\s*(.*)$/);
          if (m) f[m[1]] = m[2];
        }
        if (f.Package && / installed$/.test((f.Status || "").trim())) pkgs[f.Package] = f;
      }
      return pkgs;
    }
    var Target = class {
      constructor(shell, { sysroot = "/", runner = "", mountsText = null, media, type = null } = {}) {
        this.shell = shell;
        this.sysroot = sysroot.replace(/\/+$/, "") || "/";
        this.runner = runner;
        this.mountsText = mountsText;
        this.mediaOverride = media;
        this.typeOverride = type;
      }
      /** A console path as the shell sees it. */
      sys(p) {
        return this.sysroot === "/" ? p : `${this.sysroot}${p}`;
      }
      async sh(cmd) {
        return this.shell.exec(cmd);
      }
      async init() {
        const text = this.mountsText ?? (await this.sh("cat /proc/mounts")).stdout;
        this.mounts = parseMounts(text);
        let media = this.mediaOverride;
        if (media === void 0) media = this.mounts.some((m) => m.path === "/media") ? "/media" : null;
        this.media = media;
        this.driveRoot = media && (await this.sh(`test -d ${q(media + "/hakchi")}`)).code === 0 ? `${media}/hakchi/packages` : null;
        if (this.driveRoot) {
          const t = this.mounts.find((m) => m.path === "/media");
          this.driveFs = t ? t.type : "unknown";
        }
        this.tookOver = await this.takeOver();
        return this;
      }
      /**
       * Take over what ipk-installer (before 0.35.0) kept on the console: its folder,
       * and the record of which source each package came from. Where both exist (an
       * old version was used again since), the new record wins, and only names it
       * doesn't have are added. Nothing is deleted before its contents are moved.
       */
      async takeOver() {
        const [o, n, oo, no] = [OLD_TOOL, TOOL, OLD_ORIGINS, ORIGINS].map((p) => q(this.sys(p)));
        const r = await this.sh(`[ -e ${o} ] || [ -e ${oo} ] || exit 0
if [ -d ${o} ]; then
  if [ ! -e ${n} ]; then mv ${o} ${n} && echo moved
  elif [ -d ${o}/leftovers ]; then mkdir -p ${n}/leftovers && cp -a ${o}/leftovers/. ${n}/leftovers/ && rm -rf ${o} && echo moved
  else rm -rf ${o} && echo moved
  fi
fi
if [ -f ${oo} ]; then
  if [ ! -f ${no} ]; then mv ${oo} ${no} && echo moved
  else awk -F'\\t' 'NR == FNR { have[$1] = 1; next } !($1 in have)' ${no} ${oo} > ${no}.add && cat ${no}.add >> ${no} && rm -f ${no}.add ${oo} && echo moved
  fi
fi`);
        return /moved/.test(r.stdout);
      }
      dests() {
        const d = { root: this.sysroot, content: this.sys(CONTENT) };
        if (this.driveRoot) d.drive = this.driveRoot;
        return d;
      }
      confText() {
        const lines = Object.entries(this.dests()).map(([n, r]) => `dest ${n} ${r}`);
        return [
          ...lines,
          `src/gz local file://${this.sys(FEED)}`,
          `option lists_dir ${this.sys(TOOL + "/lists")}`,
          `option info_dir ${DB}/info`,
          `option status_file ${DB}/status`,
          `option cache_dir ${this.sys(TOOL + "/cache")}`,
          `option tmp_dir ${this.sys(TOOL + "/tmp")}`,
          `option lock_file ${this.sys(TOOL + "/lock")}`,
          "arch all 1",
          "arch classic-armv7 10",
          ""
        ].join("\n");
      }
      async put(dir, entries) {
        await this.shell.putTar(dir, tar(entries));
      }
      async writeConf() {
        await this.put(this.sys(TOOL), [{ path: "opkg.conf", data: this.confText(), mode: 420 }]);
      }
      async opkg(args) {
        const cmd = `${this.runner ? this.runner + " " : ""}${q(this.sys(TOOL + "/bin/opkg"))} -f ${q(this.sys(TOOL + "/opkg.conf"))} ${args}`;
        const r = await this.sh(`${cmd} 2>&1`);
        return { code: r.code, out: (r.stdout || "") + (r.stderr || "") };
      }
      async isSetUp() {
        return (await this.sh(`test -x ${q(this.sys(TOOL + "/bin/opkg"))} && test -f ${q(this.sys(DB + "/status"))}`)).code === 0;
      }
      async consoleType() {
        if (this.typeOverride) return this.typeOverride;
        const a = await this.sh(`hakchi eval 'echo "$sftype-$sfregion"' 2>/dev/null`);
        const t = a.stdout.trim();
        if (CONSOLE_TYPES[t]) return t;
        const b = await this.sh("readlink /var/games 2>/dev/null");
        const m = b.stdout.match(/games\/([a-z]+-[a-z]+)/);
        if (m && CONSOLE_TYPES[m[1]]) return m[1];
        return null;
      }
      /** Installed packages in every destination: { name: { Version, dest, ... } }. */
      async installed() {
        const out = {};
        for (const [dest, root] of Object.entries(this.dests())) {
          const r = await this.sh(`cat ${q((root === "/" ? "" : root) + DB + "/status")} 2>/dev/null`);
          for (const [n, f] of Object.entries(parseStatus(r.stdout))) out[n] = { ...f, dest };
        }
        return out;
      }
      /** Packages opkg left part-way (half-installed, unpacked, ...): { name: dest }. */
      async unfinished() {
        const out = {};
        for (const [dest, root] of Object.entries(this.dests())) {
          const r = await this.sh(`cat ${q((root === "/" ? "" : root) + DB + "/status")} 2>/dev/null`);
          for (const block of r.stdout.split(/\n\s*\n/)) {
            const name = (block.match(/^Package:\s*(\S+)/m) || [])[1];
            const status = ((block.match(/^Status:\s*(.*)$/m) || [])[1] || "").trim();
            if (name && status && !/ (installed|not-installed)$/.test(status)) out[name] = dest;
          }
        }
        return out;
      }
      /** The stored control file of an installed package, as text (or null). */
      async controlOf(name, dest) {
        const root = this.dests()[dest];
        if (!root) return null;
        const r = await this.sh(`cat ${q((root === "/" ? "" : root) + DB + "/info/" + name + ".control")} 2>/dev/null`);
        return r.code === 0 ? r.stdout : null;
      }
      /** The stored control fields of every installed package: { name: fields }. */
      async allControls() {
        const { parseControl } = require_package();
        const inst = await this.installed();
        const out = {};
        for (const [dest, root] of Object.entries(this.dests())) {
          const dir = (root === "/" ? "" : root) + DB + "/info";
          const r = await this.sh(`for f in ${q(dir)}/*.control; do [ -f "$f" ] && { cat "$f"; echo; echo "@@END@@"; }; done 2>/dev/null`);
          for (const block of r.stdout.split("@@END@@")) {
            const f = parseControl(block.trim());
            if (f.Package && inst[f.Package]?.dest === dest) out[f.Package] = { ...f, "Auto-Installed": inst[f.Package]["Auto-Installed"] };
          }
        }
        return out;
      }
      async fileList(name, dest) {
        const root = this.dests()[dest];
        const r = await this.sh(`cat ${q((root === "/" ? "" : root) + DB + "/info/" + name + ".list")} 2>/dev/null`);
        return r.stdout.split("\n").map((l) => l.split("	")[0]).filter(Boolean);
      }
      /** Every path opkg owns in the root destination, as console paths. */
      async ownedFiles() {
        const r = await this.sh(`cat ${q(this.sys(DB + "/info"))}/*.list 2>/dev/null`);
        const strip = this.sysroot === "/" ? (p) => p : (p) => p.startsWith(this.sysroot) ? p.slice(this.sysroot.length) : p;
        return new Set(r.stdout.split("\n").map((l) => l.split("	")[0]).filter(Boolean).map(strip));
      }
      /** Which of these console paths exist (files, folders or links). */
      async existing(paths) {
        if (!paths.length) return [];
        const dir = this.sys(TOOL + "/tmp");
        await this.put(dir, [{ path: "paths.txt", data: paths.join("\n") + "\n" }]);
        const R2 = this.sysroot === "/" ? "" : this.sysroot;
        const r = await this.sh(`while IFS= read -r p; do if [ -e ${q(R2)}"$p" ] || [ -L ${q(R2)}"$p" ]; then echo "$p"; fi; done < ${q(dir + "/paths.txt")}; rm -f ${q(dir + "/paths.txt")}`);
        return r.stdout.split("\n").filter(Boolean);
      }
      /** Re-link /var/content after installs and removals (console-base's script). */
      async linkContent() {
        const env = [];
        if (this.sysroot !== "/") env.push(`SYSROOT=${q(this.sysroot)}`);
        if (this.driveRoot && this.driveRoot !== "/media/hakchi/packages") env.push(`DRIVE=${q(this.driveRoot)}`);
        const script = this.sys("/usr/lib/console/link-content");
        return this.sh(`test -x ${q(script)} && ${env.join(" ")} sh ${q(script)}`);
      }
      async freeSpace() {
        const r = await this.sh(`df -h ${q(this.sys("/var/lib"))} 2>/dev/null | tail -1`);
        const f = r.stdout.trim().split(/\s+/);
        return f.length >= 4 ? `${f[3]} free of ${f[1]}` : "unknown";
      }
    };
    module2.exports = { Target, q, parseStatus, TOOL, OLD_TOOL, ORIGINS, OLD_ORIGINS, CONTENT, FEED, DB };
  }
});

// src/repo.js
var require_repo = __commonJS({
  "src/repo.js"(exports2, module2) {
    "use strict";
    var fs2 = require("fs");
    var path2 = require("path");
    var crypto2 = require("crypto");
    var zlib2 = require("zlib");
    var P2 = require_package();
    var { controlText } = require_cpkg();
    var LOCAL = "local";
    function cmpPart(a, b) {
      const order = (c) => c === "~" ? -1 : c === void 0 ? 0 : /[A-Za-z]/.test(c) ? c.charCodeAt(0) : c.charCodeAt(0) + 256;
      let i = 0;
      let j = 0;
      while (i < a.length || j < b.length) {
        while (i < a.length && !/\d/.test(a[i]) || j < b.length && !/\d/.test(b[j])) {
          const ca = i < a.length && !/\d/.test(a[i]) ? a[i] : void 0;
          const cb = j < b.length && !/\d/.test(b[j]) ? b[j] : void 0;
          const d2 = order(ca) - order(cb);
          if (d2) return d2 < 0 ? -1 : 1;
          if (ca !== void 0) i++;
          if (cb !== void 0) j++;
        }
        let na = "";
        let nb = "";
        while (i < a.length && /\d/.test(a[i])) na += a[i++];
        while (j < b.length && /\d/.test(b[j])) nb += b[j++];
        const d = Number(na || 0) - Number(nb || 0);
        if (d) return d < 0 ? -1 : 1;
      }
      return 0;
    }
    function splitVersion(v) {
      let s = String(v || "0");
      let epoch = 0;
      const e = s.match(/^(\d+):(.*)$/);
      if (e) {
        epoch = Number(e[1]);
        s = e[2];
      }
      const r = s.lastIndexOf("-");
      return r >= 0 ? [epoch, s.slice(0, r), s.slice(r + 1)] : [epoch, s, ""];
    }
    function compareVersions(a, b) {
      const [ea, ua, ra] = splitVersion(a);
      const [eb, ub, rb] = splitVersion(b);
      if (ea !== eb) return ea < eb ? -1 : 1;
      return cmpPart(ua, ub) || cmpPart(ra, rb);
    }
    var hash = (algo, buf) => crypto2.createHash(algo).update(buf).digest("hex");
    function indexEntries(dir, { releaseBase } = {}) {
      const files = P2.packageFiles(dir);
      return files.map((f) => {
        const buf = fs2.readFileSync(path2.join(dir, f));
        const pkg = P2.readCpkg(buf, f);
        const Filename = releaseBase ? `${releaseBase.replace(/\/+$/, "")}/${encodeURIComponent(`${pkg.control.Package}_${pkg.control.Version}`)}/${encodeURIComponent(f)}` : f;
        return { control: pkg.control, Filename, Size: String(buf.length), MD5Sum: hash("md5", buf), SHA256sum: hash("sha256", buf) };
      });
    }
    function indexText(entries, extra = {}) {
      return entries.map((e) => {
        const c = { ...e.control, Filename: e.Filename, Size: e.Size, MD5Sum: e.MD5Sum, SHA256sum: e.SHA256sum, ...extra };
        return controlText(c).trimEnd();
      }).join("\n\n") + "\n";
    }
    function writeIndex(dir, { commit, releaseBase } = {}) {
      const entries = indexEntries(dir, { releaseBase });
      const text = indexText(entries, commit ? { "Source-Commit": commit } : {});
      fs2.writeFileSync(path2.join(dir, "Packages"), text);
      fs2.writeFileSync(path2.join(dir, "Packages.gz"), zlib2.gzipSync(Buffer.from(text)));
      return entries;
    }
    function parseIndex(text) {
      return String(text).replace(/\r\n/g, "\n").split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean).map((b) => P2.parseControl(b));
    }
    function readSource(src) {
      if (src.online) return readOnline(src);
      const dir = src.dir;
      if (!fs2.existsSync(dir)) return { packages: [], note: src.local ? null : `${dir} doesn't exist` };
      const files = P2.packageFiles(dir);
      const idx = path2.join(dir, "Packages");
      let note = null;
      let entries = null;
      if (fs2.existsSync(idx)) {
        const parsed = parseIndex(fs2.readFileSync(idx, "utf8"));
        const fresh = parsed.length === files.length && parsed.every((c) => {
          const f = path2.join(dir, c.Filename || "");
          return files.includes(c.Filename) && fs2.statSync(f).size === Number(c.Size);
        });
        if (fresh) entries = parsed.map((c) => ({ control: c, Filename: c.Filename }));
        else note = "its index is out of date (run: cpkg-installer index)";
      }
      if (!entries) {
        entries = [];
        for (const f of files) {
          try {
            entries.push({ control: P2.readCpkg(fs2.readFileSync(path2.join(dir, f)), f).control, Filename: f });
          } catch {
          }
        }
      }
      return {
        note,
        packages: entries.map((e) => ({ name: e.control.Package, version: e.control.Version, control: e.control, file: path2.join(dir, e.Filename), source: src.name }))
      };
    }
    function entryUrl(base, filename) {
      if (/^https?:\/\//i.test(filename)) return filename;
      return new URL(filename, base.endsWith("/") ? base : base + "/").href;
    }
    function readOnline(src) {
      const idx = path2.join(src.dir, "Packages");
      if (!fs2.existsSync(idx)) return { packages: [], note: "not fetched yet (no answer from it so far)" };
      const fetched = fs2.statSync(idx).mtime;
      const parsed = parseIndex(fs2.readFileSync(idx, "utf8")).filter((c) => c.Package && c.Filename);
      return {
        note: src.stale ? `couldn't reach it; using the copy of its index from ${fetched.toISOString().slice(0, 16).replace("T", " ")}` : null,
        packages: parsed.map((c) => {
          const url = entryUrl(src.url, c.Filename);
          const base = decodeURIComponent(url.split("/").pop().split("?")[0]);
          return {
            name: c.Package,
            version: c.Version,
            control: c,
            source: src.name,
            file: path2.join(src.dir, "files", base),
            url,
            size: Number(c.Size) || null,
            sha256: c.SHA256sum || null,
            md5: c.MD5Sum || null
          };
        })
      };
    }
    function fetchUrl(url, { redirects = 5, timeout = 3e4 } = {}) {
      return new Promise((resolve, reject) => {
        const u = new URL(url);
        if (u.protocol !== "https:" && !(u.protocol === "http:" && /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(u.hostname))) {
          reject(new Error(`${url}: only https:// addresses are allowed (http:// only on this PC, for testing)`));
          return;
        }
        const lib = u.protocol === "https:" ? require("https") : require("http");
        const req = lib.get(u, { headers: { "User-Agent": "cpkg-installer" } }, (res) => {
          if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
            res.resume();
            if (!redirects) {
              reject(new Error(`${url}: too many redirects`));
              return;
            }
            resolve(fetchUrl(new URL(res.headers.location, u).href, { redirects: redirects - 1, timeout }));
            return;
          }
          if (res.statusCode !== 200) {
            res.resume();
            reject(new Error(`${url}: ${res.statusCode} ${res.statusMessage || ""}`.trim()));
            return;
          }
          const parts = [];
          res.on("data", (d) => parts.push(d));
          res.on("end", () => resolve(Buffer.concat(parts)));
          res.on("error", reject);
        });
        req.setTimeout(timeout, () => req.destroy(new Error(`${url}: no answer after ${timeout / 1e3} s`)));
        req.on("error", (e) => reject(new Error(e.message.startsWith(url) ? e.message : `${url}: ${e.message}`)));
      });
    }
    async function refreshSources(sources, log = () => {
    }, fetch = fetchUrl) {
      for (const src of sources.filter((s) => s.online)) {
        let text = null;
        let err = null;
        for (const name of ["Packages.gz", "Packages"]) {
          try {
            const buf = await fetch(entryUrl(src.url, name));
            text = name.endsWith(".gz") ? zlib2.gunzipSync(buf).toString("utf8") : buf.toString("utf8");
            break;
          } catch (e) {
            err = err || e;
          }
        }
        if (text === null) {
          src.stale = true;
          log(`note: ${src.name}: ${err.message}`);
          continue;
        }
        fs2.mkdirSync(src.dir, { recursive: true });
        fs2.writeFileSync(path2.join(src.dir, "Packages"), text);
      }
    }
    async function fetchPackages(pkgs, log = () => {
    }, fetch = fetchUrl) {
      for (const p of pkgs.filter((x) => x.url)) {
        const ok = (buf2) => (!p.size || buf2.length === p.size) && (!p.sha256 || hash("sha256", buf2) === p.sha256.toLowerCase()) && (p.sha256 || !p.md5 || hash("md5", buf2) === p.md5.toLowerCase());
        if (fs2.existsSync(p.file) && ok(fs2.readFileSync(p.file))) continue;
        if (!p.sha256 && !p.md5) throw new Error(`${p.source}: the index has no checksum for ${p.name} ${p.version}; not downloading it`);
        log(`Downloading ${p.name} ${p.version} from ${p.source}\u2026`);
        const buf = await fetch(p.url);
        if (p.size && buf.length !== p.size) throw new Error(`${p.name} ${p.version} from ${p.source}: the download is ${buf.length} bytes, the index says ${p.size}. Nothing was installed.`);
        if (!ok(buf)) throw new Error(`${p.name} ${p.version} from ${p.source}: the download doesn't match the checksum in the index (damaged, or changed since the index was made). Nothing was installed.`);
        fs2.mkdirSync(path2.dirname(p.file), { recursive: true });
        fs2.writeFileSync(p.file, buf);
      }
    }
    function sourcesFile(home) {
      return path2.join(home, "sources.json");
    }
    function loadSources(home, packagesDir) {
      let list = [];
      try {
        list = JSON.parse(fs2.readFileSync(sourcesFile(home), "utf8"));
      } catch {
      }
      const out = [{ name: LOCAL, dir: packagesDir || path2.join(home, "packages"), local: true }];
      for (const s of list) {
        if (s.name === LOCAL) continue;
        if (s.url) out.push({ name: s.name, url: s.url, dir: path2.join(home, "cache", s.name), local: false, online: true });
        else out.push({ name: s.name, dir: path2.resolve(home, s.dir), local: false });
      }
      return out;
    }
    function saveSources(home, sources) {
      fs2.writeFileSync(sourcesFile(home), JSON.stringify(sources.filter((s) => !s.local).map((s) => s.online ? { name: s.name, url: s.url } : { name: s.name, dir: s.dir }), null, 2) + "\n");
    }
    function catalog(sources) {
      const all = [];
      const notes = [];
      for (const s of sources) {
        const r = readSource(s);
        if (r.note) notes.push(`${s.name}: ${r.note}`);
        all.push(...r.packages);
      }
      return { all, notes };
    }
    function newest(pkgs) {
      return pkgs.slice().sort((a, b) => compareVersions(b.version, a.version))[0];
    }
    function pick(name, cat, sources, { installed, origins, from }) {
      const offers = cat.all.filter((p) => p.name === name);
      if (!offers.length) return { error: `${name} isn't in any source (${sources.map((s) => s.name).join(", ")})` };
      const have = installed[name];
      const origin = have ? origins[name] || LOCAL : null;
      const bySource = (s) => offers.filter((p) => p.source === s);
      if (from && !sources.some((s) => s.name === from)) return { error: `There's no source called ${from}` };
      if (have) {
        const want = from || origin;
        if (want !== origin) {
          if (origin === LOCAL) return { error: `${name} is installed from a local build, which no source replaces. Remove it first (cpkg-installer remove ${name}), then install it from ${want}.` };
          if (!bySource(want).length) return { error: `${want} doesn't have ${name}` };
          return { pkg: newest(bySource(want)), ask: `${name} is installed from ${origin}. Switch it to ${want}?` };
        }
        if (!bySource(origin).length) return { error: `${name} is installed from ${origin}, which doesn't have it any more` };
        return { pkg: newest(bySource(origin)) };
      }
      if (from) return bySource(from).length ? { pkg: newest(bySource(from)) } : { error: `${from} doesn't have ${name}` };
      const srcs = [...new Set(offers.map((p) => p.source))];
      if (srcs.length > 1) return { error: `${name} is in more than one source (${srcs.join(", ")}). Choose one with --from <source>` };
      return { pkg: newest(offers) };
    }
    function remoteNames(sources) {
      const names = /* @__PURE__ */ new Set();
      for (const s of sources.filter((x) => !x.local)) for (const p of readSource(s).packages) names.add(p.name);
      return names;
    }
    async function planInstall({ upgradeAll, args, sources, installed, origins, from, log = () => {
    }, confirm = async () => false }) {
      const cat = catalog(sources);
      for (const n of cat.notes) log(`note: ${n}`);
      const srcMap = /* @__PURE__ */ new Map();
      const switches = [];
      const isFile = (a) => P2.PKG_FILE.test(a) || a.includes("/") || a.includes("\\") || fs2.existsSync(a);
      let names = args.filter((a) => !isFile(a));
      const files = args.filter(isFile);
      const isLocal = (name) => (sources.find((s) => s.name === name) || {}).local;
      if (upgradeAll) {
        for (const [n, f] of Object.entries(installed)) {
          if (/^console-/.test(n)) continue;
          const own = origins[n] || LOCAL;
          const mine = cat.all.filter((p) => p.name === n && p.source === own);
          const best = mine.length ? newest(mine) : null;
          if (best && compareVersions(best.version, f.Version) > 0) names.push(n);
          for (const other of cat.all.filter((p) => p.name === n && p.source !== own && !isLocal(p.source))) {
            if (compareVersions(other.version, f.Version) > 0 && (!best || compareVersions(other.version, best.version) > 0)) {
              log(`  ${n}: ${other.source} has ${other.version} (installed ${f.Version} from ${own}); switch with: install ${n} --from ${other.source}`);
            }
          }
        }
        names = [...new Set(names)];
        if (!names.length) return { nothing: "Everything is up to date." };
        log(`Upgrading: ${names.join(", ")}`);
      }
      if (!names.length && !files.length) return { error: "Give package names, .cpkg files or folders" };
      for (const n of names) {
        const r = pick(n, cat, sources, { installed, origins, from });
        if (r.error) return { error: r.error };
        if (r.ask) {
          if (!await confirm(r.ask)) return { error: `${n} not switched (--yes switches without asking)` };
          switches.push(n);
        }
        files.push(r.pkg.file);
        srcMap.set(path2.resolve(r.pkg.file), r.pkg.source);
      }
      const candidates = [];
      const seen = /* @__PURE__ */ new Set();
      for (const p of cat.all.slice().sort((a, b) => compareVersions(b.version, a.version))) {
        if (installed[p.name] || seen.has(p.name)) continue;
        seen.add(p.name);
        candidates.push(p);
      }
      const chosen = [];
      for (const f of files) {
        const known = cat.all.find((p) => path2.resolve(p.file) === path2.resolve(f));
        if (known) {
          chosen.push(known);
          continue;
        }
        try {
          chosen.push({ control: P2.readCpkg(fs2.readFileSync(f), path2.basename(f)).control });
        } catch {
        }
      }
      const gives = (p) => [p.name || p.control.Package, ...P2.depNames(p.control.Provides)];
      const have = /* @__PURE__ */ new Set([...Object.keys(installed), ...chosen.flatMap(gives)]);
      for (const c of Object.values(installed)) for (const g of P2.depNames(c.Provides)) have.add(g);
      const pool = [];
      let queue = chosen;
      while (queue.length) {
        const next = [];
        for (const p of queue) {
          for (const d of P2.depNames(`${p.control.Depends || ""},${p.control.Recommends || ""}`)) {
            if (have.has(d)) continue;
            const c = candidates.find((x) => !pool.includes(x) && gives(x).includes(d));
            if (!c) continue;
            pool.push(c);
            gives(c).forEach((g) => have.add(g));
            next.push(c);
          }
        }
        queue = next;
      }
      for (const p of pool) if (!srcMap.has(path2.resolve(p.file))) srcMap.set(path2.resolve(p.file), p.source);
      const downloads = [...chosen, ...pool].filter((p) => p.url);
      for (const f of files) {
        if (srcMap.has(path2.resolve(f))) continue;
        const s = sources.find((x) => path2.resolve(path2.dirname(f)) === path2.resolve(x.dir));
        srcMap.set(path2.resolve(f), s && !s.local ? s.name : LOCAL);
      }
      return { files, pool: pool.map((p) => p.file), srcMap, switches, downloads };
    }
    var { ORIGINS } = require_target();
    function parseOrigins(text) {
      const out = {};
      for (const l of String(text || "").split("\n")) {
        const m = l.match(/^(\S+)\t(\S+)$/);
        if (m) out[m[1]] = m[2];
      }
      return out;
    }
    function originsText(map) {
      return Object.entries(map).sort(([a], [b]) => a.localeCompare(b)).map(([n, s]) => `${n}	${s}`).join("\n") + "\n";
    }
    module2.exports = {
      LOCAL,
      ORIGINS,
      compareVersions,
      indexEntries,
      indexText,
      writeIndex,
      parseIndex,
      readSource,
      loadSources,
      saveSources,
      catalog,
      newest,
      pick,
      planInstall,
      remoteNames,
      parseOrigins,
      originsText,
      entryUrl,
      fetchUrl,
      refreshSources,
      fetchPackages
    };
  }
});

// src/ui-scans.js
var require_ui_scans = __commonJS({
  "src/ui-scans.js"(exports2, module2) {
    "use strict";
    module2.exports = {
      "md-usa": {
        "file": "ui-md-usa.txt",
        "etcCloverUi": null,
        "menuFolders": [],
        "dir": null,
        "paths": []
      },
      "nes-usa": {
        "file": "ui-nes-usa.txt",
        "etcCloverUi": null,
        "menuFolders": [
          "/usr/share/clover-ui"
        ],
        "dir": "/usr/share/clover-ui",
        "paths": [
          ".br_filelist_before",
          ".stamp_built",
          ".stamp_configured",
          ".stamp_downloaded",
          ".stamp_extracted",
          ".stamp_patched",
          "dependencies.json",
          "init.json",
          "resources",
          "resources/animation",
          "resources/animation/blink.lua",
          "resources/animation/cursor_h.spriteanim",
          "resources/animation/cursor_thumbnails.spriteanim",
          "resources/animation/cursor_v.spriteanim",
          "resources/animation/fuwafuwa.lua",
          "resources/animation/lr_arrow.lua",
          "resources/animation/resume_arrow.spriteanim",
          "resources/animation/resume_direction.spriteanim",
          "resources/animation/slide_in.lua",
          "resources/animation/slide_out_down.lua",
          "resources/animation/slide_out_up.lua",
          "resources/animation/smoke_32.spriteanim",
          "resources/animation/smoke_64.spriteanim",
          "resources/animation/trash_close.spriteanim",
          "resources/animation/trash_in.spriteanim",
          "resources/animation/trash_open.spriteanim",
          "resources/animation/tweenanimator.lua",
          "resources/animation/wing_l_1.spriteanim",
          "resources/animation/wing_m_1.spriteanim",
          "resources/animation/wing_s_1.spriteanim",
          "resources/defaultscene.scn",
          "resources/fonts",
          "resources/fonts/debug.fnt",
          "resources/fonts/nes",
          "resources/fonts/nes/l.fnt",
          "resources/fonts/nes/m.fnt",
          "resources/fonts/nes/s.fnt",
          "resources/fonts/title.fnt",
          "resources/prefab",
          "resources/prefab/sys_dialog.scn",
          "resources/prefab/sys_game_card.scn",
          "resources/prefab/sys_game_thumbnail.scn",
          "resources/prefab/sys_wallpaper_bg0.scn",
          "resources/scripts",
          "resources/scripts/autoplaydemo.lua",
          "resources/scripts/bg.lua",
          "resources/scripts/character.lua",
          "resources/scripts/colors_nes.lua",
          "resources/scripts/core",
          "resources/scripts/core/core.lua",
          "resources/scripts/core/math.lua",
          "resources/scripts/core/pool.lua",
          "resources/scripts/core/table.lua",
          "resources/scripts/core/vector2d.lua",
          "resources/scripts/cursormanager.lua",
          "resources/scripts/data_gamelist.lua",
          "resources/scripts/dbg_menu_final.lua",
          "resources/scripts/dot_number.lua",
          "resources/scripts/effect_smoke.lua",
          "resources/scripts/gui",
          "resources/scripts/gui/gui.lua",
          "resources/scripts/gui/gui_button.lua",
          "resources/scripts/gui/gui_check.lua",
          "resources/scripts/gui/gui_element.lua",
          "resources/scripts/gui/gui_gridlayout.lua",
          "resources/scripts/gui/gui_hlayout.lua",
          "resources/scripts/gui/gui_inputs.lua",
          "resources/scripts/gui/gui_layout.lua",
          "resources/scripts/gui/gui_list.lua",
          "resources/scripts/gui/gui_popup.lua",
          "resources/scripts/gui/gui_radiogroup.lua",
          "resources/scripts/gui/gui_scroll.lua",
          "resources/scripts/gui/gui_slider.lua",
          "resources/scripts/gui/gui_vlayout.lua",
          "resources/scripts/gui_container.lua",
          "resources/scripts/gui_custom.lua",
          "resources/scripts/helper_index.lua",
          "resources/scripts/helper_nodes.lua",
          "resources/scripts/helper_table.lua",
          "resources/scripts/helper_tween.lua",
          "resources/scripts/helpers",
          "resources/scripts/helpers/httphelper.lua",
          "resources/scripts/helpers/savehelper.lua",
          "resources/scripts/lbl_component.lua",
          "resources/scripts/main.lua",
          "resources/scripts/mcp_commands.lua",
          "resources/scripts/pixel_character.lua",
          "resources/scripts/position_changer.lua",
          "resources/scripts/position_changer_node.lua",
          "resources/scripts/snd_component.lua",
          "resources/scripts/store.lua",
          "resources/scripts/suspentionpoints.lua",
          "resources/scripts/sys_boot.lua",
          "resources/scripts/sys_button.lua",
          "resources/scripts/sys_button_longpress.lua",
          "resources/scripts/sys_copyright.lua",
          "resources/scripts/sys_copyright_text.lua",
          "resources/scripts/sys_cursor.lua",
          "resources/scripts/sys_dialog.lua",
          "resources/scripts/sys_game_card.lua",
          "resources/scripts/sys_game_card_show.lua",
          "resources/scripts/sys_gametitlelist.lua",
          "resources/scripts/sys_home_floating_cards.lua",
          "resources/scripts/sys_homemenu.lua",
          "resources/scripts/sys_homemenu_sortorder.lua",
          "resources/scripts/sys_hud.lua",
          "resources/scripts/sys_manual.lua",
          "resources/scripts/sys_menubar_cm.lua",
          "resources/scripts/sys_menubaru.lua",
          "resources/scripts/sys_option.lua",
          "resources/scripts/sys_option_display.lua",
          "resources/scripts/sys_option_item.lua",
          "resources/scripts/sys_option_languages.lua",
          "resources/scripts/sys_option_setting.lua",
          "resources/scripts/sys_option_setting_item.lua",
          "resources/scripts/sys_popup_warning.lua",
          "resources/scripts/sys_resume_card.lua",
          "resources/scripts/sys_resume_changemode.lua",
          "resources/scripts/sys_resume_emptymode.lua",
          "resources/scripts/sys_resume_float_wing.lua",
          "resources/scripts/sys_resume_floating_card.lua",
          "resources/scripts/sys_resume_lockmode.lua",
          "resources/scripts/sys_resumedatalist.lua",
          "resources/scripts/sys_resumemenu.lua",
          "resources/scripts/sys_thumbnail.lua",
          "resources/scripts/sys_thumbnail_icon.lua",
          "resources/scripts/sys_transition.lua",
          "resources/scripts/sys_wallpaper.lua",
          "resources/scripts/sys_wallpaper_bg0.lua",
          "resources/scripts/sys_wallpaper_fg0.lua",
          "resources/scripts/system.lua",
          "resources/scripts/test_program.lua",
          "resources/scripts/tween",
          "resources/scripts/tween/tween.lua",
          "resources/scripts/tween/tween_animate_node.lua",
          "resources/scripts/tween/tween_callback_node.lua",
          "resources/scripts/tween/tween_coroutine_node.lua",
          "resources/scripts/tween/tween_ease.lua",
          "resources/scripts/tween/tween_loop_node.lua",
          "resources/scripts/tween/tween_manager.lua",
          "resources/scripts/tween/tween_parallel_node.lua",
          "resources/scripts/tween/tween_sequence_node.lua",
          "resources/sounds",
          "resources/sounds/hvc",
          "resources/sounds/hvc/bgm_boot.wav",
          "resources/sounds/hvc/bgm_home.wav",
          "resources/sounds/hvc/se_sys_bounce.wav",
          "resources/sounds/hvc/se_sys_cancel.wav",
          "resources/sounds/hvc/se_sys_click.wav",
          "resources/sounds/hvc/se_sys_click_game.wav",
          "resources/sounds/hvc/se_sys_cursor.wav",
          "resources/sounds/hvc/se_sys_lock.wav",
          "resources/sounds/hvc/se_sys_ng.wav",
          "resources/sounds/hvc/se_sys_push.wav",
          "resources/sounds/hvc/se_sys_smoke.wav",
          "resources/sounds/hvc/se_sys_unlock.wav",
          "resources/sprites",
          "resources/sprites/characters_sbm.json",
          "resources/sprites/characters_sbm.png",
          "resources/sprites/dot_num.json",
          "resources/sprites/dot_num.png",
          "resources/sprites/dummy.json",
          "resources/sprites/dummy.png",
          "resources/sprites/nes.json",
          "resources/sprites/nes.png",
          "resources/sprites/wallpaper-dots.json",
          "resources/sprites/wallpaper-dots.png",
          "resources/sprites/wallpaper-hvc.json",
          "resources/sprites/wallpaper-hvc.png",
          "resources/sprites/wallpaper-transit.json",
          "resources/sprites/wallpaper-transit.png",
          "resources/strings",
          "resources/strings/eur_de",
          "resources/strings/eur_de/strings.json",
          "resources/strings/eur_es",
          "resources/strings/eur_es/strings.json",
          "resources/strings/eur_fr",
          "resources/strings/eur_fr/strings.json",
          "resources/strings/eur_it",
          "resources/strings/eur_it/strings.json",
          "resources/strings/eur_nl",
          "resources/strings/eur_nl/strings.json",
          "resources/strings/eur_pt",
          "resources/strings/eur_pt/strings.json",
          "resources/strings/eur_ru",
          "resources/strings/eur_ru/strings.json",
          "resources/strings/usa_en",
          "resources/strings/usa_en/strings.json",
          "resources/sys_boot.scn"
        ]
      },
      "snes-jpn": {
        "file": "ui-snes-jpn.txt",
        "etcCloverUi": "shvc",
        "menuFolders": [
          "/usr/share/ui/shvc"
        ],
        "dir": "/usr/share/ui/shvc",
        "paths": [
          "README.md",
          "dependencies.json",
          "init.json",
          "resources",
          "resources/animation",
          "resources/animation/blink.lua",
          "resources/animation/cursor_h.spriteanim",
          "resources/animation/cursor_thumbnails.spriteanim",
          "resources/animation/cursor_v.spriteanim",
          "resources/animation/fuwafuwa.lua",
          "resources/animation/lr_arrow.lua",
          "resources/animation/resume_direction.spriteanim",
          "resources/animation/slide_in.lua",
          "resources/animation/slide_out_down.lua",
          "resources/animation/slide_out_up.lua",
          "resources/animation/smoke_32.spriteanim",
          "resources/animation/smoke_64.spriteanim",
          "resources/animation/trash_close.spriteanim",
          "resources/animation/trash_in.spriteanim",
          "resources/animation/trash_open.spriteanim",
          "resources/animation/tweenanimator.lua",
          "resources/animation/wing_l_1.spriteanim",
          "resources/animation/wing_l_2.spriteanim",
          "resources/animation/wing_m_1.spriteanim",
          "resources/animation/wing_s_1.spriteanim",
          "resources/bg.rendertarget",
          "resources/defaultscene.scn",
          "resources/fonts",
          "resources/fonts/copyright.fnt",
          "resources/fonts/debug.font",
          "resources/fonts/l.fnt",
          "resources/fonts/m.fnt",
          "resources/fonts/s.fnt",
          "resources/fonts/title.font",
          "resources/layout",
          "resources/layout/asset",
          "resources/layout/asset/sprite",
          "resources/layout/asset/sprite/effect",
          "resources/layout/asset/sprite/effect/blind.json",
          "resources/layout/asset/sprite/effect/blind.png",
          "resources/layout/asset/sprite/effect/hit_effect.json",
          "resources/layout/asset/sprite/effect/hit_effect.png",
          "resources/layout/asset/sprite/luigi",
          "resources/layout/asset/sprite/luigi/luigi_jump01.json",
          "resources/layout/asset/sprite/luigi/luigi_jump01.png",
          "resources/layout/asset/sprite/luigi/luigi_jump02.json",
          "resources/layout/asset/sprite/luigi/luigi_jump02.png",
          "resources/layout/asset/sprite/luigi/luigi_run01.json",
          "resources/layout/asset/sprite/luigi/luigi_run01.png",
          "resources/layout/asset/sprite/luigi/luigi_run02.json",
          "resources/layout/asset/sprite/luigi/luigi_run02.png",
          "resources/layout/asset/sprite/luigi/luigi_run03.json",
          "resources/layout/asset/sprite/luigi/luigi_run03.png",
          "resources/layout/asset/sprite/mario",
          "resources/layout/asset/sprite/mario/mario_dush01.json",
          "resources/layout/asset/sprite/mario/mario_dush01.png",
          "resources/layout/asset/sprite/mario/mario_dush02.json",
          "resources/layout/asset/sprite/mario/mario_dush02.png",
          "resources/layout/asset/sprite/mario/mario_dush03.json",
          "resources/layout/asset/sprite/mario/mario_dush03.png",
          "resources/layout/asset/sprite/mario/mario_jump01.json",
          "resources/layout/asset/sprite/mario/mario_jump01.png",
          "resources/layout/asset/sprite/mario/mario_jump02.json",
          "resources/layout/asset/sprite/mario/mario_jump02.png",
          "resources/layout/asset/sprite/mario/mario_look.json",
          "resources/layout/asset/sprite/mario/mario_look.png",
          "resources/layout/asset/sprite/mario/mario_run01.json",
          "resources/layout/asset/sprite/mario/mario_run01.png",
          "resources/layout/asset/sprite/mario/mario_run02.json",
          "resources/layout/asset/sprite/mario/mario_run02.png",
          "resources/layout/asset/sprite/mario/mario_run03.json",
          "resources/layout/asset/sprite/mario/mario_run03.png",
          "resources/layout/asset/sprite/mario/mario_spin01.json",
          "resources/layout/asset/sprite/mario/mario_spin01.png",
          "resources/layout/asset/sprite/mario/mario_spin02.json",
          "resources/layout/asset/sprite/mario/mario_spin02.png",
          "resources/layout/asset/sprite/unlock",
          "resources/layout/asset/sprite/unlock/flash.json",
          "resources/layout/asset/sprite/unlock/flash.png",
          "resources/layout/asset/sprite/unlock/halo.json",
          "resources/layout/asset/sprite/unlock/halo.png",
          "resources/layout/asset/sprite/unlock/halo2.json",
          "resources/layout/asset/sprite/unlock/halo2.png",
          "resources/layout/asset/sprite/unlock/present_box.json",
          "resources/layout/asset/sprite/unlock/present_box.png",
          "resources/layout/asset/sprite/unlock/present_white.json",
          "resources/layout/asset/sprite/unlock/present_white.png",
          "resources/layout/asset/sprite/wallpaper",
          "resources/layout/asset/sprite/wallpaper/pole01.json",
          "resources/layout/asset/sprite/wallpaper/pole01.png",
          "resources/layout/asset/sprite/wallpaper/pole02.json",
          "resources/layout/asset/sprite/wallpaper/pole02.png",
          "resources/layout/asset/sprite/wallpaper/pole03.json",
          "resources/layout/asset/sprite/wallpaper/pole03.png",
          "resources/layout/asset/sprite/wallpaper/pole04.json",
          "resources/layout/asset/sprite/wallpaper/pole04.png",
          "resources/layout/asset/sprite/wallpaper/wall.json",
          "resources/layout/asset/sprite/wallpaper/wall.png",
          "resources/layout/asset/sprite/wallpaper/wall_far.json",
          "resources/layout/asset/sprite/wallpaper/wall_far.png",
          "resources/layout/asset/sprite/wallpaper/wall_near.json",
          "resources/layout/asset/sprite/wallpaper/wall_near.png",
          "resources/layout/lyt_blind.sceneanimation",
          "resources/layout/lyt_blind@in.sceneanimation",
          "resources/layout/lyt_blind@out.sceneanimation",
          "resources/layout/lyt_hit.sceneanimation",
          "resources/layout/lyt_hit@hit_game.sceneanimation",
          "resources/layout/lyt_hit@hit_option.sceneanimation",
          "resources/layout/lyt_luigi.sceneanimation",
          "resources/layout/lyt_luigi@jump.sceneanimation",
          "resources/layout/lyt_luigi@run.sceneanimation",
          "resources/layout/lyt_luigi@wait.sceneanimation",
          "resources/layout/lyt_mario.sceneanimation",
          "resources/layout/lyt_mario@in.sceneanimation",
          "resources/layout/lyt_mario@jump01.sceneanimation",
          "resources/layout/lyt_mario@jump02.sceneanimation",
          "resources/layout/lyt_mario@jump03.sceneanimation",
          "resources/layout/lyt_mario@lookup.sceneanimation",
          "resources/layout/lyt_mario@out.sceneanimation",
          "resources/layout/lyt_mario@run.sceneanimation",
          "resources/layout/lyt_mario@spin.sceneanimation",
          "resources/layout/lyt_mario@wait.sceneanimation",
          "resources/layout/lyt_resume_overwrite.sceneanimation",
          "resources/layout/lyt_unlock.sceneanimation",
          "resources/layout/lyt_unlock@end.sceneanimation",
          "resources/layout/lyt_unlock@loop.sceneanimation",
          "resources/layout/lyt_unlock@start.sceneanimation",
          "resources/layout/lyt_wallpaper.sceneanimation",
          "resources/layout/lyt_wallpaper_default.sceneanimation",
          "resources/layout/lyt_wallpaper_pole.sceneanimation",
          "resources/prefab",
          "resources/prefab/bg.scn",
          "resources/prefab/demo.scn",
          "resources/prefab/sys_dialog.scn",
          "resources/prefab/sys_game_card.scn",
          "resources/prefab/sys_game_thumbnail.scn",
          "resources/prefab/sys_option_display_frame_item.scn",
          "resources/scripts",
          "resources/scripts/app",
          "resources/scripts/app/clover_autocancel.lua",
          "resources/scripts/app/clover_bg.lua",
          "resources/scripts/app/clover_character.lua",
          "resources/scripts/app/clover_const.lua",
          "resources/scripts/app/clover_demo.lua",
          "resources/scripts/app/clover_dialog.lua",
          "resources/scripts/app/clover_elements.lua",
          "resources/scripts/app/clover_event.lua",
          "resources/scripts/app/clover_layout.lua",
          "resources/scripts/app/clover_nodeanim.lua",
          "resources/scripts/app/clover_pad.lua",
          "resources/scripts/app/clover_scene.lua",
          "resources/scripts/app/clover_task.lua",
          "resources/scripts/app/clover_transition.lua",
          "resources/scripts/app/clover_util.lua",
          "resources/scripts/core",
          "resources/scripts/core/core.lua",
          "resources/scripts/core/math.lua",
          "resources/scripts/core/pool.lua",
          "resources/scripts/core/table.lua",
          "resources/scripts/core/vector2d.lua",
          "resources/scripts/cursormanager.lua",
          "resources/scripts/data_gamelist.lua",
          "resources/scripts/dbg_menu_final.lua",
          "resources/scripts/decorativeframes.lua",
          "resources/scripts/dot_number.lua",
          "resources/scripts/effect_smoke.lua",
          "resources/scripts/env",
          "resources/scripts/env/colors_eur.lua",
          "resources/scripts/env/colors_jpn.lua",
          "resources/scripts/env/colors_usa.lua",
          "resources/scripts/env/env_common.lua",
          "resources/scripts/env/env_jpn.lua",
          "resources/scripts/gui",
          "resources/scripts/gui/gui.lua",
          "resources/scripts/gui/gui_button.lua",
          "resources/scripts/gui/gui_check.lua",
          "resources/scripts/gui/gui_element.lua",
          "resources/scripts/gui/gui_gridlayout.lua",
          "resources/scripts/gui/gui_hlayout.lua",
          "resources/scripts/gui/gui_inputs.lua",
          "resources/scripts/gui/gui_layout.lua",
          "resources/scripts/gui/gui_list.lua",
          "resources/scripts/gui/gui_popup.lua",
          "resources/scripts/gui/gui_radiogroup.lua",
          "resources/scripts/gui/gui_scroll.lua",
          "resources/scripts/gui/gui_slider.lua",
          "resources/scripts/gui/gui_vlayout.lua",
          "resources/scripts/gui_container.lua",
          "resources/scripts/gui_custom.lua",
          "resources/scripts/helper_index.lua",
          "resources/scripts/helper_nodes.lua",
          "resources/scripts/helper_table.lua",
          "resources/scripts/helper_tween.lua",
          "resources/scripts/helpers",
          "resources/scripts/helpers/httphelper.lua",
          "resources/scripts/helpers/savehelper.lua",
          "resources/scripts/lbl_component.lua",
          "resources/scripts/main.lua",
          "resources/scripts/manual_lbl_component.lua",
          "resources/scripts/mcp_commands.lua",
          "resources/scripts/node",
          "resources/scripts/node/node_bg.lua",
          "resources/scripts/platform.lua",
          "resources/scripts/position_changer.lua",
          "resources/scripts/position_changer_node.lua",
          "resources/scripts/savecontenthelper.lua",
          "resources/scripts/snd_component.lua",
          "resources/scripts/store.lua",
          "resources/scripts/store_myplay_data.lua",
          "resources/scripts/suspentionpoints.lua",
          "resources/scripts/sys_boot.lua",
          "resources/scripts/sys_button.lua",
          "resources/scripts/sys_button_longpress.lua",
          "resources/scripts/sys_copyright.lua",
          "resources/scripts/sys_copyright_text.lua",
          "resources/scripts/sys_cursor.lua",
          "resources/scripts/sys_dialog.lua",
          "resources/scripts/sys_fade.lua",
          "resources/scripts/sys_game_card.lua",
          "resources/scripts/sys_game_card_show.lua",
          "resources/scripts/sys_gametitlelist.lua",
          "resources/scripts/sys_home_floating_cards.lua",
          "resources/scripts/sys_homemenu.lua",
          "resources/scripts/sys_homemenu_sortorder.lua",
          "resources/scripts/sys_hud.lua",
          "resources/scripts/sys_manual.lua",
          "resources/scripts/sys_menubar_cm.lua",
          "resources/scripts/sys_menubaru.lua",
          "resources/scripts/sys_option.lua",
          "resources/scripts/sys_option_display.lua",
          "resources/scripts/sys_option_item.lua",
          "resources/scripts/sys_option_languages.lua",
          "resources/scripts/sys_option_setting.lua",
          "resources/scripts/sys_option_setting_item.lua",
          "resources/scripts/sys_popup_unlock.lua",
          "resources/scripts/sys_popup_warning.lua",
          "resources/scripts/sys_resume_card.lua",
          "resources/scripts/sys_resume_changemode.lua",
          "resources/scripts/sys_resume_emptymode.lua",
          "resources/scripts/sys_resume_float_wing.lua",
          "resources/scripts/sys_resume_floating_card.lua",
          "resources/scripts/sys_resume_lockmode.lua",
          "resources/scripts/sys_resumedatalist.lua",
          "resources/scripts/sys_resumedummy.lua",
          "resources/scripts/sys_resumemenu.lua",
          "resources/scripts/sys_sram_icon.lua",
          "resources/scripts/sys_thumbnail.lua",
          "resources/scripts/sys_thumbnail_icon.lua",
          "resources/scripts/system.lua",
          "resources/scripts/test_program.lua",
          "resources/scripts/tween",
          "resources/scripts/tween/tween.lua",
          "resources/scripts/tween/tween_animate_node.lua",
          "resources/scripts/tween/tween_callback_node.lua",
          "resources/scripts/tween/tween_coroutine_callback.lua",
          "resources/scripts/tween/tween_coroutine_node.lua",
          "resources/scripts/tween/tween_ease.lua",
          "resources/scripts/tween/tween_loop_node.lua",
          "resources/scripts/tween/tween_manager.lua",
          "resources/scripts/tween/tween_parallel_node.lua",
          "resources/scripts/tween/tween_sequence_node.lua",
          "resources/scripts/tween/tween_wait_condition_node.lua",
          "resources/sounds",
          "resources/sounds/hvc",
          "resources/sounds/hvc/bgm_boot.wav",
          "resources/sounds/hvc/bgm_home.wav",
          "resources/sounds/hvc/se_sys_attention.wav",
          "resources/sounds/hvc/se_sys_blind_close.wav",
          "resources/sounds/hvc/se_sys_blind_open.wav",
          "resources/sounds/hvc/se_sys_bounce.wav",
          "resources/sounds/hvc/se_sys_bounce_short.wav",
          "resources/sounds/hvc/se_sys_cancel.wav",
          "resources/sounds/hvc/se_sys_click.wav",
          "resources/sounds/hvc/se_sys_click_game.wav",
          "resources/sounds/hvc/se_sys_click_replay.wav",
          "resources/sounds/hvc/se_sys_click_short.wav",
          "resources/sounds/hvc/se_sys_cursor.wav",
          "resources/sounds/hvc/se_sys_delete.wav",
          "resources/sounds/hvc/se_sys_lock.wav",
          "resources/sounds/hvc/se_sys_open_effect.wav",
          "resources/sounds/hvc/se_sys_push.wav",
          "resources/sounds/hvc/se_sys_smoke.wav",
          "resources/sounds/hvc/se_sys_tremble.wav",
          "resources/sounds/hvc/se_sys_unlock.wav",
          "resources/sounds/hvc/se_sys_up.wav",
          "resources/sprites",
          "resources/sprites/dot_num.json",
          "resources/sprites/dot_num.png",
          "resources/sprites/dummy.json",
          "resources/sprites/dummy.png",
          "resources/sprites/frame_preview.json",
          "resources/sprites/frame_preview.png",
          "resources/sprites/frame_thumbnail.json",
          "resources/sprites/frame_thumbnail.png",
          "resources/sprites/packed.json",
          "resources/sprites/packed.png",
          "resources/strings",
          "resources/strings/eur_de",
          "resources/strings/eur_de/strings.lng",
          "resources/strings/eur_es",
          "resources/strings/eur_es/strings.lng",
          "resources/strings/eur_fr",
          "resources/strings/eur_fr/strings.lng",
          "resources/strings/eur_it",
          "resources/strings/eur_it/strings.lng",
          "resources/strings/eur_nl",
          "resources/strings/eur_nl/strings.lng",
          "resources/strings/eur_pt",
          "resources/strings/eur_pt/strings.lng",
          "resources/strings/eur_ru",
          "resources/strings/eur_ru/strings.lng",
          "resources/strings/jpn_ja",
          "resources/strings/jpn_ja/strings.lng",
          "resources/strings/usa_en",
          "resources/strings/usa_en/strings.lng",
          "resources/sys_boot.scn",
          "resources/version"
        ]
      },
      "snes-usa": {
        "file": "ui-snes-usa.txt",
        "etcCloverUi": "snes-usa",
        "menuFolders": [
          "/usr/share/clover-ui",
          "/usr/share/ui/snes-usa"
        ],
        "dir": "/usr/share/ui/snes-usa",
        "paths": [
          "README.md",
          "dependencies.json",
          "init.json",
          "resources",
          "resources/animation",
          "resources/animation/blink.lua",
          "resources/animation/cursor_h.spriteanim",
          "resources/animation/cursor_thumbnails.spriteanim",
          "resources/animation/cursor_v.spriteanim",
          "resources/animation/fuwafuwa.lua",
          "resources/animation/lr_arrow.lua",
          "resources/animation/resume_direction.spriteanim",
          "resources/animation/slide_in.lua",
          "resources/animation/slide_out_down.lua",
          "resources/animation/slide_out_up.lua",
          "resources/animation/smoke_32.spriteanim",
          "resources/animation/smoke_64.spriteanim",
          "resources/animation/trash_close.spriteanim",
          "resources/animation/trash_in.spriteanim",
          "resources/animation/trash_open.spriteanim",
          "resources/animation/tweenanimator.lua",
          "resources/animation/wing_l_1.spriteanim",
          "resources/animation/wing_l_2.spriteanim",
          "resources/animation/wing_m_1.spriteanim",
          "resources/animation/wing_s_1.spriteanim",
          "resources/bg.rendertarget",
          "resources/defaultscene.scn",
          "resources/fonts",
          "resources/fonts/copyright.fnt",
          "resources/fonts/debug.font",
          "resources/fonts/l.font",
          "resources/fonts/m.font",
          "resources/fonts/s.font",
          "resources/fonts/title.font",
          "resources/layout",
          "resources/layout/asset",
          "resources/layout/asset/sprite",
          "resources/layout/asset/sprite/effect",
          "resources/layout/asset/sprite/effect/blind.json",
          "resources/layout/asset/sprite/effect/blind.png",
          "resources/layout/asset/sprite/effect/hit_effect.json",
          "resources/layout/asset/sprite/effect/hit_effect.png",
          "resources/layout/asset/sprite/luigi",
          "resources/layout/asset/sprite/luigi/luigi_jump01.json",
          "resources/layout/asset/sprite/luigi/luigi_jump01.png",
          "resources/layout/asset/sprite/luigi/luigi_jump02.json",
          "resources/layout/asset/sprite/luigi/luigi_jump02.png",
          "resources/layout/asset/sprite/luigi/luigi_run01.json",
          "resources/layout/asset/sprite/luigi/luigi_run01.png",
          "resources/layout/asset/sprite/luigi/luigi_run02.json",
          "resources/layout/asset/sprite/luigi/luigi_run02.png",
          "resources/layout/asset/sprite/luigi/luigi_run03.json",
          "resources/layout/asset/sprite/luigi/luigi_run03.png",
          "resources/layout/asset/sprite/mario",
          "resources/layout/asset/sprite/mario/mario_dush01.json",
          "resources/layout/asset/sprite/mario/mario_dush01.png",
          "resources/layout/asset/sprite/mario/mario_dush02.json",
          "resources/layout/asset/sprite/mario/mario_dush02.png",
          "resources/layout/asset/sprite/mario/mario_dush03.json",
          "resources/layout/asset/sprite/mario/mario_dush03.png",
          "resources/layout/asset/sprite/mario/mario_jump01.json",
          "resources/layout/asset/sprite/mario/mario_jump01.png",
          "resources/layout/asset/sprite/mario/mario_jump02.json",
          "resources/layout/asset/sprite/mario/mario_jump02.png",
          "resources/layout/asset/sprite/mario/mario_look.json",
          "resources/layout/asset/sprite/mario/mario_look.png",
          "resources/layout/asset/sprite/mario/mario_run01.json",
          "resources/layout/asset/sprite/mario/mario_run01.png",
          "resources/layout/asset/sprite/mario/mario_run02.json",
          "resources/layout/asset/sprite/mario/mario_run02.png",
          "resources/layout/asset/sprite/mario/mario_run03.json",
          "resources/layout/asset/sprite/mario/mario_run03.png",
          "resources/layout/asset/sprite/mario/mario_spin01.json",
          "resources/layout/asset/sprite/mario/mario_spin01.png",
          "resources/layout/asset/sprite/mario/mario_spin02.json",
          "resources/layout/asset/sprite/mario/mario_spin02.png",
          "resources/layout/asset/sprite/unlock",
          "resources/layout/asset/sprite/unlock/flash.json",
          "resources/layout/asset/sprite/unlock/flash.png",
          "resources/layout/asset/sprite/unlock/halo.json",
          "resources/layout/asset/sprite/unlock/halo.png",
          "resources/layout/asset/sprite/unlock/halo2.json",
          "resources/layout/asset/sprite/unlock/halo2.png",
          "resources/layout/asset/sprite/unlock/present_box.json",
          "resources/layout/asset/sprite/unlock/present_box.png",
          "resources/layout/asset/sprite/unlock/present_white.json",
          "resources/layout/asset/sprite/unlock/present_white.png",
          "resources/layout/asset/sprite/wallpaper",
          "resources/layout/asset/sprite/wallpaper/pole01.json",
          "resources/layout/asset/sprite/wallpaper/pole01.png",
          "resources/layout/asset/sprite/wallpaper/pole02.json",
          "resources/layout/asset/sprite/wallpaper/pole02.png",
          "resources/layout/asset/sprite/wallpaper/pole03.json",
          "resources/layout/asset/sprite/wallpaper/pole03.png",
          "resources/layout/asset/sprite/wallpaper/pole04.json",
          "resources/layout/asset/sprite/wallpaper/pole04.png",
          "resources/layout/asset/sprite/wallpaper/wall.json",
          "resources/layout/asset/sprite/wallpaper/wall.png",
          "resources/layout/asset/sprite/wallpaper/wall_far.json",
          "resources/layout/asset/sprite/wallpaper/wall_far.png",
          "resources/layout/asset/sprite/wallpaper/wall_near.json",
          "resources/layout/asset/sprite/wallpaper/wall_near.png",
          "resources/layout/lyt_blind.sceneanimation",
          "resources/layout/lyt_blind@in.sceneanimation",
          "resources/layout/lyt_blind@out.sceneanimation",
          "resources/layout/lyt_hit.sceneanimation",
          "resources/layout/lyt_hit@hit_game.sceneanimation",
          "resources/layout/lyt_hit@hit_option.sceneanimation",
          "resources/layout/lyt_luigi.sceneanimation",
          "resources/layout/lyt_luigi@jump.sceneanimation",
          "resources/layout/lyt_luigi@run.sceneanimation",
          "resources/layout/lyt_luigi@wait.sceneanimation",
          "resources/layout/lyt_mario.sceneanimation",
          "resources/layout/lyt_mario@in.sceneanimation",
          "resources/layout/lyt_mario@jump01.sceneanimation",
          "resources/layout/lyt_mario@jump02.sceneanimation",
          "resources/layout/lyt_mario@jump03.sceneanimation",
          "resources/layout/lyt_mario@lookup.sceneanimation",
          "resources/layout/lyt_mario@out.sceneanimation",
          "resources/layout/lyt_mario@run.sceneanimation",
          "resources/layout/lyt_mario@spin.sceneanimation",
          "resources/layout/lyt_mario@wait.sceneanimation",
          "resources/layout/lyt_resume_overwrite.sceneanimation",
          "resources/layout/lyt_unlock.sceneanimation",
          "resources/layout/lyt_unlock@end.sceneanimation",
          "resources/layout/lyt_unlock@loop.sceneanimation",
          "resources/layout/lyt_unlock@start.sceneanimation",
          "resources/layout/lyt_wallpaper.sceneanimation",
          "resources/layout/lyt_wallpaper_default.sceneanimation",
          "resources/layout/lyt_wallpaper_pole.sceneanimation",
          "resources/prefab",
          "resources/prefab/bg.scn",
          "resources/prefab/demo.scn",
          "resources/prefab/sys_dialog.scn",
          "resources/prefab/sys_game_card.scn",
          "resources/prefab/sys_game_thumbnail.scn",
          "resources/prefab/sys_option_display_frame_item.scn",
          "resources/scripts",
          "resources/scripts/app",
          "resources/scripts/app/clover_autocancel.lua",
          "resources/scripts/app/clover_bg.lua",
          "resources/scripts/app/clover_character.lua",
          "resources/scripts/app/clover_const.lua",
          "resources/scripts/app/clover_demo.lua",
          "resources/scripts/app/clover_dialog.lua",
          "resources/scripts/app/clover_elements.lua",
          "resources/scripts/app/clover_event.lua",
          "resources/scripts/app/clover_layout.lua",
          "resources/scripts/app/clover_nodeanim.lua",
          "resources/scripts/app/clover_pad.lua",
          "resources/scripts/app/clover_scene.lua",
          "resources/scripts/app/clover_task.lua",
          "resources/scripts/app/clover_transition.lua",
          "resources/scripts/app/clover_util.lua",
          "resources/scripts/core",
          "resources/scripts/core/core.lua",
          "resources/scripts/core/math.lua",
          "resources/scripts/core/pool.lua",
          "resources/scripts/core/table.lua",
          "resources/scripts/core/vector2d.lua",
          "resources/scripts/cursormanager.lua",
          "resources/scripts/data_gamelist.lua",
          "resources/scripts/dbg_menu_final.lua",
          "resources/scripts/decorativeframes.lua",
          "resources/scripts/dot_number.lua",
          "resources/scripts/effect_smoke.lua",
          "resources/scripts/env",
          "resources/scripts/env/colors_eur.lua",
          "resources/scripts/env/colors_jpn.lua",
          "resources/scripts/env/colors_usa.lua",
          "resources/scripts/env/env_common.lua",
          "resources/scripts/env/env_usa.lua",
          "resources/scripts/gui",
          "resources/scripts/gui/gui.lua",
          "resources/scripts/gui/gui_button.lua",
          "resources/scripts/gui/gui_check.lua",
          "resources/scripts/gui/gui_element.lua",
          "resources/scripts/gui/gui_gridlayout.lua",
          "resources/scripts/gui/gui_hlayout.lua",
          "resources/scripts/gui/gui_inputs.lua",
          "resources/scripts/gui/gui_layout.lua",
          "resources/scripts/gui/gui_list.lua",
          "resources/scripts/gui/gui_popup.lua",
          "resources/scripts/gui/gui_radiogroup.lua",
          "resources/scripts/gui/gui_scroll.lua",
          "resources/scripts/gui/gui_slider.lua",
          "resources/scripts/gui/gui_vlayout.lua",
          "resources/scripts/gui_container.lua",
          "resources/scripts/gui_custom.lua",
          "resources/scripts/helper_index.lua",
          "resources/scripts/helper_nodes.lua",
          "resources/scripts/helper_table.lua",
          "resources/scripts/helper_tween.lua",
          "resources/scripts/helpers",
          "resources/scripts/helpers/httphelper.lua",
          "resources/scripts/helpers/savehelper.lua",
          "resources/scripts/lbl_component.lua",
          "resources/scripts/main.lua",
          "resources/scripts/manual_lbl_component.lua",
          "resources/scripts/mcp_commands.lua",
          "resources/scripts/node",
          "resources/scripts/node/node_bg.lua",
          "resources/scripts/platform.lua",
          "resources/scripts/position_changer.lua",
          "resources/scripts/position_changer_node.lua",
          "resources/scripts/savecontenthelper.lua",
          "resources/scripts/snd_component.lua",
          "resources/scripts/store.lua",
          "resources/scripts/store_myplay_data.lua",
          "resources/scripts/suspentionpoints.lua",
          "resources/scripts/sys_boot.lua",
          "resources/scripts/sys_button.lua",
          "resources/scripts/sys_button_longpress.lua",
          "resources/scripts/sys_copyright.lua",
          "resources/scripts/sys_copyright_text.lua",
          "resources/scripts/sys_cursor.lua",
          "resources/scripts/sys_dialog.lua",
          "resources/scripts/sys_fade.lua",
          "resources/scripts/sys_game_card.lua",
          "resources/scripts/sys_game_card_show.lua",
          "resources/scripts/sys_gametitlelist.lua",
          "resources/scripts/sys_home_floating_cards.lua",
          "resources/scripts/sys_homemenu.lua",
          "resources/scripts/sys_homemenu_sortorder.lua",
          "resources/scripts/sys_hud.lua",
          "resources/scripts/sys_manual.lua",
          "resources/scripts/sys_menubar_cm.lua",
          "resources/scripts/sys_menubaru.lua",
          "resources/scripts/sys_option.lua",
          "resources/scripts/sys_option_display.lua",
          "resources/scripts/sys_option_item.lua",
          "resources/scripts/sys_option_languages.lua",
          "resources/scripts/sys_option_setting.lua",
          "resources/scripts/sys_option_setting_item.lua",
          "resources/scripts/sys_popup_unlock.lua",
          "resources/scripts/sys_popup_warning.lua",
          "resources/scripts/sys_resume_card.lua",
          "resources/scripts/sys_resume_changemode.lua",
          "resources/scripts/sys_resume_emptymode.lua",
          "resources/scripts/sys_resume_float_wing.lua",
          "resources/scripts/sys_resume_floating_card.lua",
          "resources/scripts/sys_resume_lockmode.lua",
          "resources/scripts/sys_resumedatalist.lua",
          "resources/scripts/sys_resumedummy.lua",
          "resources/scripts/sys_resumemenu.lua",
          "resources/scripts/sys_sram_icon.lua",
          "resources/scripts/sys_thumbnail.lua",
          "resources/scripts/sys_thumbnail_icon.lua",
          "resources/scripts/system.lua",
          "resources/scripts/test_program.lua",
          "resources/scripts/tween",
          "resources/scripts/tween/tween.lua",
          "resources/scripts/tween/tween_animate_node.lua",
          "resources/scripts/tween/tween_callback_node.lua",
          "resources/scripts/tween/tween_coroutine_callback.lua",
          "resources/scripts/tween/tween_coroutine_node.lua",
          "resources/scripts/tween/tween_ease.lua",
          "resources/scripts/tween/tween_loop_node.lua",
          "resources/scripts/tween/tween_manager.lua",
          "resources/scripts/tween/tween_parallel_node.lua",
          "resources/scripts/tween/tween_sequence_node.lua",
          "resources/scripts/tween/tween_wait_condition_node.lua",
          "resources/sounds",
          "resources/sounds/hvc",
          "resources/sounds/hvc/bgm_boot.wav",
          "resources/sounds/hvc/bgm_home.wav",
          "resources/sounds/hvc/se_sys_attention.wav",
          "resources/sounds/hvc/se_sys_blind_close.wav",
          "resources/sounds/hvc/se_sys_blind_open.wav",
          "resources/sounds/hvc/se_sys_bounce.wav",
          "resources/sounds/hvc/se_sys_bounce_short.wav",
          "resources/sounds/hvc/se_sys_cancel.wav",
          "resources/sounds/hvc/se_sys_click.wav",
          "resources/sounds/hvc/se_sys_click_game.wav",
          "resources/sounds/hvc/se_sys_click_replay.wav",
          "resources/sounds/hvc/se_sys_click_short.wav",
          "resources/sounds/hvc/se_sys_cursor.wav",
          "resources/sounds/hvc/se_sys_delete.wav",
          "resources/sounds/hvc/se_sys_lock.wav",
          "resources/sounds/hvc/se_sys_open_effect.wav",
          "resources/sounds/hvc/se_sys_push.wav",
          "resources/sounds/hvc/se_sys_smoke.wav",
          "resources/sounds/hvc/se_sys_tremble.wav",
          "resources/sounds/hvc/se_sys_unlock.wav",
          "resources/sounds/hvc/se_sys_up.wav",
          "resources/sprites",
          "resources/sprites/dot_num.json",
          "resources/sprites/dot_num.png",
          "resources/sprites/dummy.json",
          "resources/sprites/dummy.png",
          "resources/sprites/frame_preview.json",
          "resources/sprites/frame_preview.png",
          "resources/sprites/frame_thumbnail.json",
          "resources/sprites/frame_thumbnail.png",
          "resources/sprites/packed.json",
          "resources/sprites/packed.png",
          "resources/strings",
          "resources/strings/eur_de",
          "resources/strings/eur_de/strings.lng",
          "resources/strings/eur_es",
          "resources/strings/eur_es/strings.lng",
          "resources/strings/eur_fr",
          "resources/strings/eur_fr/strings.lng",
          "resources/strings/eur_it",
          "resources/strings/eur_it/strings.lng",
          "resources/strings/eur_nl",
          "resources/strings/eur_nl/strings.lng",
          "resources/strings/eur_pt",
          "resources/strings/eur_pt/strings.lng",
          "resources/strings/eur_ru",
          "resources/strings/eur_ru/strings.lng",
          "resources/strings/jpn_ja",
          "resources/strings/jpn_ja/strings.lng",
          "resources/strings/usa_en",
          "resources/strings/usa_en/strings.lng",
          "resources/sys_boot.scn",
          "resources/version"
        ]
      }
    };
  }
});

// src/paths.js
var require_paths = __commonJS({
  "src/paths.js"(exports2, module2) {
    "use strict";
    var SCANS = require_ui_scans();
    var UI_DIRS = {
      "nes-usa": { dir: "/usr/share/clover-ui", source: "survey" },
      "nes-eur": { dir: "/usr/share/clover-ui", source: "assumed" },
      "nes-jpn": { dir: "/usr/share/clover-ui", source: "assumed" },
      "hvcj-jpn": { dir: "/usr/share/clover-ui", source: "assumed" },
      "snes-usa": { dir: "/usr/share/ui/snes-usa", source: "survey", etcCloverUi: true },
      "snes-eur": { dir: "/usr/share/ui/snes-eur", source: "assumed", etcCloverUi: true },
      "snes-jpn": { dir: "/usr/share/ui/shvc", source: "survey", etcCloverUi: true }
      // md-*: the Genesis / Mega Drive Mini's menu isn't a clover menu: no folder
      // (md-usa scanned: no menu folder, no /etc/clover/ui).
    };
    for (const [type, scan] of Object.entries(SCANS)) {
      if (UI_DIRS[type] && scan.dir === UI_DIRS[type].dir) UI_DIRS[type].source = "scan";
    }
    var REGIONAL = ["resources/strings/", "resources/scripts/env/"];
    var UI_FILES = {
      nes: { closed: [], entries: [] },
      snes: { closed: [], entries: [] }
    };
    for (const [type, scan] of Object.entries(SCANS)) {
      const fam = require_package().CONSOLE_TYPES[type];
      if (!UI_FILES[fam] || !scan.paths.length) continue;
      const all = new Set(scan.paths);
      const isDir = (p) => scan.paths.some((o) => o.startsWith(p + "/"));
      const seen = new Set(UI_FILES[fam].entries.map(([p]) => p));
      for (const p of all) {
        const e = isDir(p) ? `${p}/` : p;
        if (seen.has(e)) continue;
        seen.add(e);
        UI_FILES[fam].entries.push([e, `scan ${type}`]);
        if (e.endsWith("/") && !REGIONAL.includes(e) && !UI_FILES[fam].closed.includes(e)) UI_FILES[fam].closed.push(e);
      }
    }
    var UI_TYPE_FILES = {};
    for (const [type, scan] of Object.entries(SCANS)) {
      if (!scan.paths.length) continue;
      const isDir = (p) => scan.paths.some((o) => o.startsWith(p + "/"));
      const entries = scan.paths.map((p) => [isDir(p) ? `${p}/` : p, `scan ${type}`]);
      UI_TYPE_FILES[type] = { entries, closed: entries.map(([e]) => e).filter((e) => e.endsWith("/")) };
    }
    for (const [fam, p, source] of [
      ["snes", "resources/sprites/packed.png", "confirmed snes-jpn"],
      ["snes", "resources/layout/asset/sprite/wallpaper/", "confirmed snes-jpn"],
      ["snes", "resources/layout/asset/sprite/wallpaper/wall.png", "confirmed snes-jpn"],
      ["snes", "resources/strings/jpn_ja/strings.lng", "survey snes-jpn"]
    ]) {
      if (!UI_FILES[fam].entries.some(([e]) => e === p)) UI_FILES[fam].entries.push([p, source]);
    }
    function familyOf(type) {
      return require_package().CONSOLE_TYPES[type];
    }
    function uiTypes(family) {
      return Object.keys(UI_DIRS).filter((t) => !family || familyOf(t) === family);
    }
    function typesForDir(dir) {
      const d = dir.replace(/\/+$/, "");
      return Object.keys(UI_DIRS).filter((t) => UI_DIRS[t].dir === d);
    }
    var trees = {};
    function tree(family) {
      if (trees[family]) return trees[family];
      const root = { children: /* @__PURE__ */ new Map(), dir: true, closed: false };
      const def = UI_FILES[family] || UI_TYPE_FILES[family];
      if (!def) return trees[family] = root;
      for (const [p, source] of def.entries) {
        const isDir = p.endsWith("/");
        let node = root;
        for (const seg of p.replace(/\/$/, "").split("/")) {
          if (!node.children.has(seg)) node.children.set(seg, { children: /* @__PURE__ */ new Map(), dir: false, closed: false, source: null });
          node = node.children.get(seg);
        }
        node.source = source;
        node.known = true;
        if (isDir) node.dir = true;
      }
      for (const c of def.closed) {
        let node = root;
        for (const seg of c.replace(/\/$/, "").split("/")) node = node && node.children.get(seg);
        if (node) node.closed = true;
      }
      return trees[family] = root;
    }
    function lev(a, b) {
      const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
      for (let j = 1; j <= b.length; j++) d[0][j] = j;
      for (let i = 1; i <= a.length; i++) {
        for (let j = 1; j <= b.length; j++) {
          d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        }
      }
      return d[a.length][b.length];
    }
    function similar(a, b, last = false) {
      if (a === b) return false;
      if (a.toLowerCase() === b.toLowerCase()) return true;
      if (a + "s" === b || b + "s" === a) return true;
      if (last) {
        const stem = (n) => n.replace(/\.[^.]+$/, "");
        return a.includes(".") && b.includes(".") && stem(a) === stem(b);
      }
      return Math.min(a.length, b.length) >= 5 && lev(a, b) === 1;
    }
    function resolves(node, segs) {
      for (const s of segs) {
        if (!node.children.has(s)) return false;
        node = node.children.get(s);
      }
      return node.known;
    }
    function checkUiPath(family, sub) {
      const segs = sub.replace(/^\/+|\/+$/g, "").split("/").filter(Boolean);
      let node = tree(family);
      let openAbove = false;
      for (let i = 0; i < segs.length; i++) {
        const seg = segs[i];
        if (node.children.has(seg)) {
          if (node.dir && node.known && !node.closed) openAbove = true;
          node = node.children.get(seg);
          continue;
        }
        const rest = segs.slice(i + 1);
        for (const [name, child] of node.children) {
          if (similar(seg, name, !rest.length) && (resolves(child, rest) || node.closed && !rest.length)) {
            return { status: "near", fix: [...segs.slice(0, i), name, ...rest].join("/"), wrong: seg, right: name };
          }
        }
        if (node.closed) return { status: "missing", where: segs.slice(0, i).join("/") + "/" };
        if (openAbove || node.dir && node.known) return { status: "unchecked" };
        return { status: "unknown" };
      }
      return node.known ? { status: "known", source: node.source } : { status: "unchecked" };
    }
    function checkUiPathFor(type, sub) {
      return UI_TYPE_FILES[type] ? checkUiPath(type, sub) : checkUiPath(familyOf(type), sub);
    }
    function pathsScript() {
      const byDir = /* @__PURE__ */ new Map();
      for (const [t, u] of Object.entries(UI_DIRS)) byDir.set(u.dir, [...byDir.get(u.dir) || [], t]);
      const { CONSOLE_TYPES } = require_package();
      const fams = /* @__PURE__ */ new Map();
      for (const [t, f] of Object.entries(CONSOLE_TYPES)) fams.set(f, [...fams.get(f) || [], t]);
      return `#!/bin/sh
# Part of console-base: where things are on this console. Source it:
#   . /usr/lib/console/paths
# CONSOLE_TYPE    hakchi's console code (/etc/console/type), e.g. snes-jpn
# CONSOLE_FAMILY  nes, snes or md
# CONSOLE_UI      the menu's folder, e.g. /usr/share/ui/shvc (empty if the
#                 console's menu has no clover UI folder, like the Genesis Mini)
CONSOLE_TYPE="$(cat /etc/console/type 2>/dev/null)"
case "$CONSOLE_TYPE" in
${[...fams].map(([f, ts]) => `  ${ts.join("|")}) CONSOLE_FAMILY=${f} ;;`).join("\n")}
  *) CONSOLE_FAMILY= ;;
esac
case "$CONSOLE_TYPE" in
${[...byDir].map(([d, ts]) => `  ${ts.join("|")}) CONSOLE_UI=${d} ;;`).join("\n")}
  *) CONSOLE_UI= ;;
esac
# A console type this file doesn't know yet: the SNES consoles name their menu
# folder in /etc/clover/ui.
if [ -z "$CONSOLE_UI" ] && [ -s /etc/clover/ui ]; then
  CONSOLE_UI="/usr/share/ui/$(cat /etc/clover/ui)"
fi
`;
    }
    function describe(type) {
      const lines = [];
      const types = type ? [type] : Object.keys(require_package().CONSOLE_TYPES);
      lines.push("Menu folder by console type:");
      for (const t of types) {
        const u = UI_DIRS[t];
        lines.push(`  ${t.padEnd(9)} ${u ? `${u.dir.padEnd(24)} (${u.source})` : "no clover menu folder"}`);
      }
      const fams = [...new Set(types.map(familyOf))].filter((f) => UI_FILES[f]);
      for (const f of fams) {
        lines.push("", `Known paths in the ${f} menu folder:`);
        for (const [p, s] of UI_FILES[f].entries) lines.push(`  ${p.padEnd(52)} ${s}${UI_FILES[f].closed.includes(p) ? ", whole contents known" : ""}`);
      }
      return lines.join("\n");
    }
    module2.exports = { UI_DIRS, UI_FILES, UI_TYPE_FILES, checkUiPathFor, uiTypes, typesForDir, familyOf, checkUiPath, pathsScript, describe, similar };
  }
});

// src/base.js
var require_base = __commonJS({
  "src/base.js"(exports2, module2) {
    "use strict";
    var { makeCpkg, CONSOLE_TYPES } = require_package();
    var { pathsScript } = require_paths();
    var BASE_VERSION = "0.2.0";
    var MAINTAINER = "cpkg-installer <4770097+DNA64@users.noreply.github.com>";
    var LINK_CONTENT = `#!/bin/sh
# Part of console-base: link /var/content/<Package> to every installed content
# package, on the drive or on internal storage. Runs at boot and after installs.
R="\${SYSROOT:-}"
DRIVE="\${DRIVE:-/media/hakchi/packages}"
LINKS="$R/var/content"
mkdir -p "$LINKS" || exit 0
for l in "$LINKS"/*; do [ -L "$l" ] && rm -f "$l"; done
for d in "$R/var/lib/packages/content" "$DRIVE/content"; do
  [ -d "$d" ] || continue
  for p in "$d"/*; do
    [ -d "$p" ] && ln -sfn "$p" "$LINKS/\${p##*/}"
  done
done
exit 0
`;
    var INIT_SCRIPT = `#!/bin/sh
# Part of console-base: at boot, link content packages into /var/content and
# run the packages' boot hooks from /etc/console/boot.d (NN-<Package>, in order).
case "$1" in
  start|"") ;;
  *) exit 0 ;;
esac
/usr/lib/console/link-content
for h in /etc/console/boot.d/[0-9][0-9]-*; do
  [ -f "$h" ] && sh "$h" start
done
exit 0
`;
    function basePackages(type) {
      const family = CONSOLE_TYPES[type];
      if (!family) throw new Error(`Unknown console type "${type}"`);
      const base = makeCpkg(
        {
          Package: "console-base",
          Version: BASE_VERSION,
          Architecture: "all",
          Maintainer: MAINTAINER,
          Description: "Console base for CommunityPKG packages on Hakchi2 CE\nLinks content packages into /var/content, runs boot hooks from\n/etc/console/boot.d, and says where the menu is (/usr/lib/console/paths).",
          Section: "system",
          Essential: "yes",
          License: "GPL-2.0-only",
          Console: "all"
        },
        {},
        [
          { path: "usr/lib/console/link-content", data: Buffer.from(LINK_CONTENT), mode: 493 },
          { path: "etc/init.d/S05console-base", data: Buffer.from(INIT_SCRIPT), mode: 493 },
          { path: "usr/lib/console/paths", data: Buffer.from(pathsScript()), mode: 420 },
          { path: "etc/console/boot.d/README", data: Buffer.from('Boot hooks: NN-<Package> scripts, run in order at every boot with "start".\n'), mode: 420 }
        ]
      );
      const id = makeCpkg(
        {
          Package: `console-${type}`,
          Version: BASE_VERSION,
          Provides: `console-family-${family}, console-classic`,
          Architecture: "all",
          Maintainer: MAINTAINER,
          Description: `Identifies this console as ${type}`,
          Section: "system",
          License: "GPL-2.0-only",
          Console: type
        },
        {},
        [{ path: "etc/console/type", data: Buffer.from(`${type}
`), mode: 420 }]
      );
      return [base, id];
    }
    module2.exports = { basePackages, BASE_VERSION, LINK_CONTENT };
  }
});

// package.json
var require_package2 = __commonJS({
  "package.json"(exports2, module2) {
    module2.exports = {
      name: "cpkg-installer",
      version: "0.35.0",
      description: "Install CommunityPKG (.cpkg) packages on a Hakchi2 CE NES/SNES Classic or Genesis Mini over USB SSH (proof of concept)",
      main: "src/cli.js",
      scripts: {
        build: "esbuild src/cli.js --bundle --platform=node --target=node18 --format=cjs --external:cpu-features --external:*.node --outfile=dist/cpkg-installer.cjs && esbuild src/ci.js --bundle --platform=node --target=node20 --format=cjs --external:cpu-features --external:*.node --outfile=dist/cpkg-ci.cjs",
        test: "node --test test/installer.test.js test/ci.test.js"
      },
      dependencies: {
        "multicast-dns": "^7.2.5",
        ssh2: "^1.17.0"
      },
      devDependencies: {
        esbuild: "^0.28.2"
      },
      private: true,
      license: "GPL-2.0-only",
      engines: {
        node: ">=18"
      }
    };
  }
});

// src/commands.js
var require_commands = __commonJS({
  "src/commands.js"(exports2, module2) {
    "use strict";
    var fs2 = require("fs");
    var path2 = require("path");
    var crypto2 = require("crypto");
    var { controlText } = require_cpkg();
    var { gzip } = require_archive();
    var { checkPaths: checkPaths2, mountFor } = require_policy();
    var P2 = require_package();
    var { basePackages } = require_base();
    var { q, TOOL, OLD_TOOL, CONTENT, FEED, DB } = require_target();
    var RESERVED2 = [
      [DB, "opkg's package database"],
      [TOOL, "this tool's own files"],
      [OLD_TOOL, "this tool's own files (its old name)"],
      [CONTENT, "the content destination and the feed"],
      ["/var/content", "the content links console-base manages"],
      ["/etc/console/type", "the console's identity (console-<type>)"]
    ];
    var RESTART_RANK = { none: 0, ui: 1, console: 2 };
    var UserError = class extends Error {
    };
    function under(p, prefix) {
      return p === prefix || p.startsWith(prefix + "/");
    }
    function hash(alg, buf) {
      return crypto2.createHash(alg).update(buf).digest("hex");
    }
    function loadCpkgFiles(args) {
      const files = [];
      for (const a of args) {
        if (!fs2.existsSync(a)) throw new UserError(`${a} doesn't exist`);
        if (fs2.statSync(a).isDirectory()) {
          const found = P2.packageFiles(a).map((n) => path2.join(a, n));
          if (!found.length) throw new UserError(`${a} has no .cpkg files`);
          files.push(...found);
        } else files.push(a);
      }
      return files.map((f) => {
        const buf = fs2.readFileSync(f);
        const pkg = P2.readCpkg(buf, path2.basename(f));
        return { ...pkg, buf, file: f, name: pkg.control.Package, version: pkg.control.Version };
      });
    }
    function printProblems(pkgs, log) {
      let errors = 0;
      for (const p of pkgs) {
        for (const pr of p.issues) {
          log(`  ${pr.level === "error" ? "ERROR" : "warn "}  ${p.name || path2.basename(p.file)}: ${pr.text}`);
          if (pr.level === "error") errors++;
        }
      }
      return errors;
    }
    function check(args, log) {
      const pkgs = loadCpkgFiles(args);
      for (const p of pkgs) p.issues = P2.checkPackage(p);
      const errors = printProblems(pkgs, log);
      for (const p of pkgs) {
        const n = p.issues.filter((i) => i.level === "error").length;
        log(`${n ? "FAIL" : "OK  "}  ${p.name} ${p.version} (${p.control.Architecture}, ${P2.isContent(p.control) ? "content" : "system"} package, ${p.data.filter((e) => e.type !== "dir").length} files)`);
      }
      return errors === 0;
    }
    function build(dir, outDir, log, opts = {}) {
      const built = P2.buildFolder(dir, opts);
      fs2.mkdirSync(outDir, { recursive: true });
      let ok = true;
      for (const b of built) {
        if (b.localVersion) log(`  note   ${b.control.Package}: a source also has this package, so this local build is version ${b.control.Version}`);
        if (b.addedReadme) log(`  note   ${b.control.Package}: the folder had no CONTROL/readme.md; added one made from the control fields (unknown fields left blank)`);
        const file = path2.join(outDir, b.fileName);
        fs2.writeFileSync(file, b.cpkg);
        fs2.rmSync(file.replace(/\.cpkg$/, ".ipk"), { force: true });
        const pkg = P2.readCpkg(b.cpkg, b.fileName);
        const issues = P2.checkPackage(pkg);
        for (const i of issues) log(`  ${i.level === "error" ? "ERROR" : "warn "}  ${b.control.Package}: ${i.text}`);
        if (issues.some((i) => i.level === "error")) ok = false;
        log(`Built ${file}`);
      }
      return ok;
    }
    async function setup(t, opkgBinary, log) {
      const type = await t.consoleType();
      if (!type) throw new UserError("Couldn't tell which console this is (hakchi didn't report a console type)");
      log(`Console type: ${type}`);
      await t.sh(`mkdir -p ${q(t.sys(TOOL + "/bin"))} ${q(t.sys(TOOL + "/lists"))} ${q(t.sys(TOOL + "/tmp"))} ${q(t.sys(TOOL + "/cache"))} ${q(t.sys(DB + "/info"))} ${q(t.sys(CONTENT))}`);
      await t.put(t.sys(TOOL + "/bin"), [{ path: "opkg", data: opkgBinary, mode: 493 }]);
      await t.sh(`chmod 755 ${q(t.sys(TOOL + "/bin/opkg"))}; touch ${q(t.sys(DB + "/status"))}`);
      if (t.driveRoot) await t.sh(`mkdir -p ${q(t.driveRoot)}`);
      await t.writeConf();
      const base = basePackages(type).map((b) => ({ ...P2.readCpkg(b.cpkg, b.fileName), buf: b.cpkg, file: b.fileName, name: b.control.Package, version: b.control.Version }));
      await pushFeed(t, base);
      let r = await t.opkg("update");
      if (r.code === 0) r = await t.opkg(`install -d root ${base.map((b) => b.name).join(" ")}`);
      await cleanFeed(t);
      if (r.code !== 0) throw new UserError(`Installing the console base failed:
${r.out}`);
      await t.linkContent();
      log(`Installed opkg and the console base (${base.map((b) => `${b.name} ${b.version}`).join(", ")}).`);
      log(`Destinations: ${Object.entries(t.dests()).map(([n, r2]) => `${n} ${r2}`).join(", ")}`);
    }
    function olderThan(a, b) {
      const pa = String(a || "0").split(/[^0-9]+/).map(Number);
      const pb = String(b || "0").split(/[^0-9]+/).map(Number);
      for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) < (pb[i] || 0);
      }
      return false;
    }
    async function baseOutdated(t) {
      const type = await t.consoleType();
      const inst = await t.installed();
      return basePackages(type).map((b) => ({ name: b.control.Package, have: inst[b.control.Package] && inst[b.control.Package].Version, want: b.control.Version, b })).filter((x) => !x.have || olderThan(x.have, x.want));
    }
    async function updateBase(t, log) {
      const old = await baseOutdated(t);
      if (!old.length) return false;
      log(`Updating the console base: ${old.map((x) => `${x.name} ${x.have || "(missing)"} \u2192 ${x.want}`).join(", ")}`);
      const pkgs = old.map((x) => ({ ...P2.readCpkg(x.b.cpkg, x.b.fileName), buf: x.b.cpkg, file: x.b.fileName, name: x.name, version: x.want }));
      await pushFeed(t, pkgs);
      let r = await t.opkg("update");
      if (r.code === 0) r = await t.opkg(`install -d root ${pkgs.map((p) => p.name).join(" ")}`);
      await cleanFeed(t);
      if (r.code !== 0) throw new UserError(`Updating the console base failed:
${r.out}`);
      return true;
    }
    var HAKCHI_ROOTFS = "/var/lib/hakchi/rootfs";
    var LEFTOVERS = TOOL + "/leftovers";
    async function findLeftovers(t, args) {
      const PATHS = require_paths();
      const type = await t.consoleType();
      const ui = PATHS.UI_DIRS[type];
      if (!ui) return [];
      const pkgs = loadCpkgFiles(args).filter((p) => p.name && !P2.isContent(p.control));
      const owned = await t.ownedFiles();
      const cands = [];
      for (const p of pkgs) {
        const prefix = `usr/share/${p.name}/`;
        for (const e of p.data) {
          const rel = e.path.replace(/^\.\//, "");
          if (e.type !== "file" || !rel.startsWith(prefix + "resources/")) continue;
          const menuPath = `${ui.dir}/${rel.slice(prefix.length)}`;
          if (!owned.has(menuPath)) cands.push({ pkg: p.name, path: menuPath });
        }
      }
      if (!cands.length) return [];
      const present = new Set(await t.existing(cands.map((c) => HAKCHI_ROOTFS + c.path)));
      return cands.filter((c) => present.has(HAKCHI_ROOTFS + c.path));
    }
    async function moveLeftovers(t, list2, log) {
      const dir = `${LEFTOVERS}/${(/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-")}`;
      for (const l of list2) {
        const to = dir + l.path;
        await t.sh(`mkdir -p ${q(t.sys(path2.posix.dirname(to)))} && mv ${q(t.sys(HAKCHI_ROOTFS + l.path))} ${q(t.sys(to))}`);
        log(`  moved ${HAKCHI_ROOTFS}${l.path} \u2192 ${to}`);
      }
      log(`To put them back: cpkg-installer run "cp -a ${dir}/. ${HAKCHI_ROOTFS}/" and restart the console.`);
      return dir;
    }
    var THEME_MANAGER_FILES = ["/etc/preinit.d/b8024_themeselector", "/etc/console/theme-manager"];
    function coversOf(control, uiDir) {
      return String(control.Covers || "").split(",").map((x) => x.trim()).filter(Boolean).map((x) => x.startsWith("$CONSOLE_UI") ? uiDir ? uiDir + x.slice("$CONSOLE_UI".length) : null : x).filter(Boolean);
    }
    async function installedHmods(t) {
      const r = await t.sh(`ls ${q(t.sys("/var/lib/hakchi/hmod"))} 2>/dev/null`);
      return r.stdout.split("\n").map((l) => l.trim()).filter((l) => l.startsWith("uninstall-")).map((l) => l.slice("uninstall-".length));
    }
    async function bindMounts(t) {
      const r = await t.sh("cat /proc/self/mountinfo 2>/dev/null");
      const out = {};
      for (const l of r.stdout.split("\n")) {
        const f = l.split(" ");
        if (f.length > 5 && f[3] !== "/") out[f[4].replace(/\\040/g, " ")] = f[3].replace(/\\040/g, " ");
      }
      return out;
    }
    async function checkCovers(t, type, pkgs, log) {
      const PATHS = require_paths();
      const uiDir = PATHS.UI_DIRS[type] && PATHS.UI_DIRS[type].dir;
      const covering = pkgs.filter((p) => p.control.Covers);
      if (!covering.length) return;
      const controls = await t.allControls();
      const manager = (await t.existing(THEME_MANAGER_FILES)).length || Object.values(controls).some((c) => /\bmenu-theme-manager\b/.test(c.Provides || "")) || pkgs.some((p) => /\bmenu-theme-manager\b/.test(p.control.Provides || ""));
      if (manager) {
        log("A theme manager (Theme Selector) is installed: themes are picked there, so their own boot hooks do nothing and they can sit side by side.");
        return;
      }
      let mounts = null;
      let hmods = null;
      for (const p of covering) {
        const mine = new Set(coversOf(p.control, uiDir));
        for (const [n, c] of Object.entries(controls)) {
          if (n === p.name || !c.Covers) continue;
          const shared = coversOf(c, uiDir).filter((x) => mine.has(x));
          if (shared.length) p.issues.push({ level: "error", text: `${n} also changes ${shared.slice(0, 3).map((x) => x.split("/").slice(-2).join("/")).join(", ")}${shared.length > 3 ? ` and ${shared.length - 3} more` : ""}. Remove it first (cpkg-installer remove ${n})` });
        }
        for (const o of covering) {
          if (o === p || o.name === p.name) continue;
          const shared = coversOf(o.control, uiDir).filter((x) => mine.has(x));
          if (shared.length && p.name < o.name) p.issues.push({ level: "error", text: `${o.name}, installed with it, changes the same files (${shared[0].split("/").slice(-2).join("/")}\u2026): install one of them` });
        }
        if (!mounts) mounts = await bindMounts(t);
        const foreign = [...mine].filter((x) => mounts[t.sys(x)] && !mounts[t.sys(x)].includes(`/${p.name}/`));
        if (foreign.length) {
          if (!hmods) hmods = await installedHmods(t);
          p.issues.push({
            level: "error",
            text: `something already lays its own file over ${foreign[0]}${foreign.length > 1 ? ` (and ${foreign.length - 1} more)` : ""}, from ${mounts[t.sys(foreign[0])]}. That's usually a theme hmod: uninstall it in Hakchi2 CE first${hmods.length ? ` (installed hmods: ${hmods.join(", ")})` : ""}`
          });
        }
      }
    }
    async function getOrigins(t) {
      const R2 = require_repo();
      return R2.parseOrigins((await t.sh(`cat ${q(t.sys(R2.ORIGINS))} 2>/dev/null`)).stdout);
    }
    async function setOrigins(t, changes) {
      const R2 = require_repo();
      const map = await getOrigins(t);
      for (const [n, s] of Object.entries(changes)) {
        if (s) map[n] = s;
        else delete map[n];
      }
      const text = R2.originsText(map);
      await t.sh(`mkdir -p ${q(t.sys(path2.posix.dirname(R2.ORIGINS)))} && printf %s ${q(text)} > ${q(t.sys(R2.ORIGINS))}`);
      return map;
    }
    function notInstalled(name, inst) {
      const norm = (x) => x.toLowerCase().replace(/[^a-z0-9]/g, "");
      const words = (x) => x.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
      const lev = (a, b) => {
        const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
        for (let j = 1; j <= b.length; j++) d[0][j] = j;
        for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        return d[a.length][b.length];
      };
      const names = Object.keys(inst).filter((n) => !isBase(n)).sort();
      const want = norm(name);
      const ws = words(name);
      const scored = names.map((n) => {
        const nn = norm(n);
        const shared = ws.filter((w) => words(n).some((v) => v.includes(w) || w.includes(v))).length;
        const close = nn.includes(want) || want.includes(nn) || lev(nn, want) <= Math.max(2, Math.floor(want.length / 5));
        return { n, score: (close ? 10 : 0) + shared };
      }).filter((x) => x.score >= 2).sort((a, b) => b.score - a.score || a.n.localeCompare(b.n));
      if (scored.length) return `${name} is not installed. Did you mean ${scored.slice(0, 3).map((x) => x.n).join(" or ")}?`;
      if (!names.length) return `${name} is not installed (no packages are installed, apart from the console base)`;
      return `${name} is not installed. Installed packages: ${names.slice(0, 10).join(", ")}${names.length > 10 ? `, \u2026 (run: cpkg-installer list)` : ""}`;
    }
    async function pushFeed(t, pkgs) {
      const stanzas = [];
      const entries = [];
      const seen = /* @__PURE__ */ new Set();
      for (const p of pkgs) {
        const fileName = `${p.name}_${p.version}_${p.control.Architecture}${P2.EXT}`;
        if (seen.has(fileName)) continue;
        seen.add(fileName);
        entries.push({ path: fileName, data: p.buf, mode: 420 });
        const ctl = { ...p.control };
        delete ctl.Filename;
        delete ctl.Size;
        delete ctl.MD5Sum;
        delete ctl.SHA256sum;
        stanzas.push(controlText({ ...ctl, Filename: fileName, Size: String(p.buf.length), MD5Sum: hash("md5", p.buf), SHA256sum: hash("sha256", p.buf) }));
      }
      const index = Buffer.from(stanzas.join("\n"));
      entries.push({ path: "Packages", data: index }, { path: "Packages.gz", data: gzip(index) });
      await t.sh(`rm -rf ${q(t.sys(FEED))} && mkdir -p ${q(t.sys(FEED))}`);
      await t.put(t.sys(FEED), entries);
    }
    async function cleanFeed(t) {
      await t.sh(`rm -rf ${q(t.sys(FEED))} ${q(t.sys(TOOL + "/lists"))}/* ${q(t.sys(TOOL + "/tmp"))}/* ${q(t.sys(TOOL + "/cache"))}/* 2>/dev/null; true`);
    }
    async function requireSetUp(t) {
      if (!await t.isSetUp()) throw new UserError("opkg is not set up on this console yet. Run: cpkg-installer setup");
      await t.writeConf();
    }
    async function install(t, args, opts, log) {
      await requireSetUp(t);
      await updateBase(t, log);
      const type = await t.consoleType();
      const requested = loadCpkgFiles(args);
      const pool = (opts.pool ? loadCpkgFiles(opts.pool) : opts.repo?.length ? loadCpkgFiles(opts.repo) : []).filter((p) => !requested.some((r2) => r2.file === p.file));
      const extra = needed(requested, pool);
      const all = [...requested, ...extra];
      const owned = await t.ownedFiles();
      const before = await t.installed();
      const R2 = require_repo();
      const srcOf = (p) => opts.sources && opts.sources.get(path2.resolve(p.file)) || R2.LOCAL;
      const origins = await getOrigins(t);
      for (const p of all) {
        if (!p.name || !before[p.name] || (opts.switch || []).includes(p.name)) continue;
        const from = origins[p.name] || R2.LOCAL;
        if (from !== srcOf(p)) {
          p.pinned = from === R2.LOCAL ? `${p.name} is installed from a local build, which no source replaces. Remove it first, then install it from ${srcOf(p)}` : `${p.name} is installed from ${from}${srcOf(p) === R2.LOCAL ? ", so a local build can't replace it" : ""}. Remove it first${srcOf(p) === R2.LOCAL ? "" : `, or switch with: install ${p.name} --from ${srcOf(p)}`}`;
        }
      }
      for (const p of all) {
        p.issues = P2.checkPackage(p);
        if (p.pinned) p.issues.push({ level: "error", text: p.pinned });
        const c = p.control;
        if (!p.name) continue;
        const consoles = String(c.Console || "all").split(",").map((s) => s.trim());
        if (!consoles.includes("all") && type && !consoles.includes(type) && !consoles.includes(P2.CONSOLE_TYPES[type])) {
          p.issues.push({ level: "error", text: `made for ${c.Console}, but this console is ${type}` });
        }
        if (P2.isContent(c)) continue;
        const paths = P2.installedPaths(p);
        for (const bad of checkPaths2(paths, t.mounts)) p.issues.push({ level: "error", text: `${bad.reason}` });
        for (const pth of paths) {
          const r2 = RESERVED2.find(([prefix]) => under(pth, prefix));
          if (r2 && !p.name.startsWith("console-")) p.issues.push({ level: "error", text: `${pth} is ${r2[1]}` });
        }
      }
      const systemPkgs = all.filter((p) => p.name && !P2.isContent(p.control));
      const candidates = [...new Set(systemPkgs.flatMap((p) => P2.installedPaths(p)))].filter((x) => !owned.has(x));
      const present = new Set(await t.existing(candidates));
      const same = /* @__PURE__ */ new Set();
      {
        const crypto3 = require("crypto");
        const want = {};
        for (const p of systemPkgs) for (const e of p.data || []) {
          const x = "/" + e.path.replace(/^\.\//, "");
          if (e.type !== "dir" && e.type !== "symlink" && present.has(x) && e.data) want[x] = crypto3.createHash("md5").update(e.data).digest("hex");
        }
        const off = Object.keys(want).filter((x) => {
          const m = mountFor(x, t.mounts || []);
          return m && m.path !== "/";
        });
        if (off.length) {
          const back = Object.fromEntries(off.map((x) => [t.sys(x), x]));
          const r2 = await t.sh(`md5sum ${Object.keys(back).map(q).join(" ")} 2>/dev/null`);
          for (const line of r2.stdout.split("\n")) {
            const m = line.match(/^([0-9a-f]{32})\s+(.+)$/);
            if (m && back[m[2]] && want[back[m[2]]] === m[1]) same.add(back[m[2]]);
          }
        }
        if (same.size) log(`Already on the console with the same content, taken over by the package: ${[...same].join(", ")}`);
      }
      const keep = [];
      const confOf = (p) => new Set(String(p.controlFiles && (p.controlFiles.conffiles || p.controlFiles["./conffiles"]) || "").split("\n").map((l) => l.trim()).filter(Boolean));
      for (const p of systemPkgs) {
        const conf = confOf(p);
        const clash = P2.installedPaths(p).filter((x) => present.has(x) && !conf.has(x) && !same.has(x));
        for (const x of P2.installedPaths(p)) if (present.has(x) && conf.has(x)) keep.push(x);
        if (clash.length) {
          p.issues.push({
            level: "error",
            text: `would overwrite ${clash.length} file(s) that opkg didn't install (from hakchi, an hmod or the firmware): ${clash.slice(0, 5).join(", ")}${clash.length > 5 ? ", \u2026" : ""}`
          });
        }
      }
      await checkCovers(t, type, systemPkgs, log);
      const errors = printProblems(all, log);
      if (errors) throw new UserError(`Nothing was installed: ${errors} problem(s) above.`);
      const contentDest = (p) => t.driveRoot && !opts.internal && p.control["Install-Location"] !== "internal" ? "drive" : "content";
      const contentReq = requested.filter((p) => P2.isContent(p.control));
      const systemReq = requested.filter((p) => !P2.isContent(p.control));
      const recommended = new Set(systemReq.flatMap((p) => P2.depNames(p.control.Recommends)));
      for (const p of extra) if (P2.isContent(p.control) && recommended.has(p.name) && !contentReq.includes(p)) contentReq.push(p);
      const KEEP = TOOL + "/keep";
      if (keep.length) {
        log(`Keeping the config file(s) already on the console: ${keep.join(", ")}`);
        for (const x of keep) await t.sh(`mkdir -p ${q(t.sys(path2.posix.dirname(KEEP + x)))} && mv ${q(t.sys(x))} ${q(t.sys(KEEP + x))}`);
      }
      const restoreKept = async () => {
        for (const x of keep) await t.sh(`[ -f ${q(t.sys(KEEP + x))} ] && mkdir -p ${q(t.sys(path2.posix.dirname(x)))} && mv -f ${q(t.sys(KEEP + x))} ${q(t.sys(x))}`);
        if (keep.length) await t.sh(`rm -rf ${q(t.sys(KEEP))}`);
      };
      await pushFeed(t, all);
      const force = opts.reinstall ? " --force-reinstall" : "";
      let r = await t.opkg("update");
      if (r.code !== 0) {
        await cleanFeed(t);
        await restoreKept();
        throw new UserError(`opkg couldn't read the feed:
${r.out}`);
      }
      const fail = async () => {
        await cleanFeed(t);
        await restoreKept();
        const debris = Object.keys(await t.unfinished()).filter((n) => all.some((p) => p.name === n));
        for (const n of debris) await t.opkg(`remove --force-depends ${n}`);
        if (debris.length) log(`Cleaned up what opkg left part-way: ${debris.join(", ")}`);
        await t.linkContent();
        const now = await t.installed();
        const done = all.filter((p) => now[p.name] && now[p.name].Version === p.version && (!before[p.name] || before[p.name].Version !== p.version)).map((p) => p.name);
        const notDone = requested.filter((p) => !now[p.name] || now[p.name].Version !== p.version).map((p) => p.name);
        throw new UserError(`${done.length ? `Installed: ${done.join(", ")}. ` : ""}Not installed: ${notDone.join(", ") || "none"} (see opkg's messages above).`);
      };
      const groups = {};
      for (const p of contentReq) (groups[contentDest(p)] ||= []).push(p.name);
      for (const [dest, names] of Object.entries(groups)) {
        log(`Installing content onto ${dest === "drive" ? `the drive (${t.driveRoot})` : "internal storage"}: ${names.join(", ")}`);
        r = await t.opkg(`install -d ${dest}${force} ${names.join(" ")}`);
        log(indent(r.out));
        if (r.code !== 0) await fail();
      }
      if (systemReq.length) {
        log(`Installing: ${systemReq.map((p) => `${p.name} ${p.version}`).join(", ")}`);
        r = await t.opkg(`install -d root${force} ${systemReq.map((p) => p.name).join(" ")}`);
        log(indent(r.out));
        if (r.code !== 0) await fail();
      }
      await cleanFeed(t);
      await restoreKept();
      await t.linkContent();
      const after = await t.installed();
      const changed = Object.keys(after).filter((n) => !before[n] || before[n].Version !== after[n].Version || opts.reinstall && requested.some((p) => p.name === n));
      let restart = "none";
      for (const n of changed) {
        const ctl = P2.parseControl(await t.controlOf(n, after[n].dest) || "");
        const want = ctl.Restart || all.find((p) => p.name === n)?.control.Restart || "none";
        if (RESTART_RANK[want] > RESTART_RANK[restart]) restart = want;
      }
      if (changed.length) restart = "console";
      const origin = {};
      for (const n of changed) {
        const p = all.find((x) => x.name === n);
        if (p) origin[n] = srcOf(p);
      }
      if (Object.keys(origin).length) await setOrigins(t, origin);
      return { restart, changed };
    }
    function needed(requested, pool) {
      const picked = [];
      const names = (p) => [p.name, ...P2.depNames(p.control.Provides)];
      const have = new Set(requested.flatMap(names));
      let queue = [...requested];
      while (queue.length) {
        const next = [];
        for (const p of queue) {
          for (const dep of P2.depNames(`${p.control.Depends || ""},${p.control.Recommends || ""}`)) {
            if (have.has(dep)) continue;
            const cands = pool.filter((c) => !picked.includes(c) && names(c).includes(dep));
            if (!cands.length) continue;
            const best = cands.sort((a, b) => a.version < b.version ? 1 : -1)[0];
            picked.push(best);
            names(best).forEach((n) => have.add(n));
            next.push(best);
          }
        }
        queue = next;
      }
      return picked;
    }
    function indent(text) {
      return String(text || "").trim().split("\n").filter(Boolean).map((l) => `    ${l}`).join("\n");
    }
    async function remove(t, args, opts, log) {
      await requireSetUp(t);
      const names = args.map((a) => {
        if (!P2.PKG_FILE.test(a)) return a;
        let n = null;
        if (fs2.existsSync(a)) n = P2.readCpkg(fs2.readFileSync(a), path2.basename(a)).control.Package;
        if (!n) n = path2.basename(a).split("_")[0].replace(P2.PKG_FILE, "");
        log(`${path2.basename(a)} is ${n}`);
        return n;
      });
      const inst = await t.installed();
      for (const n of names) {
        if (!inst[n]) throw new UserError(notInstalled(n, inst));
        if (isBase(n)) throw new UserError(`${n} is part of the console base; use uninstall-tool to remove everything`);
      }
      const ctl = await t.allControls();
      {
        const going = new Set(names);
        const gives = (n) => [n, ...P2.depNames(ctl[n]?.Provides)];
        const stillGiven = (d) => Object.keys(ctl).some((o) => !going.has(o) && gives(o).includes(d));
        const blocked = [];
        for (const n of names) {
          const users = Object.keys(ctl).filter((o) => !going.has(o) && !isBase(o) && P2.depNames(ctl[o].Depends).some((d) => gives(n).includes(d) && !stillGiven(d)));
          if (users.length) blocked.push(`${n} is needed by ${users.join(", ")}`);
        }
        if (blocked.length) {
          const users = [...new Set(blocked.flatMap((b) => b.split(" is needed by ")[1].split(", ")))];
          throw new UserError(`${blocked.join("; ")}. Remove them together: cpkg-installer remove ${[...users, ...names].join(" ")}`);
        }
      }
      const removing = new Set(names);
      const provides = (n) => [n, ...P2.depNames(ctl[n]?.Provides)];
      const neededBy = (n) => Object.keys(ctl).filter((o) => !removing.has(o) && P2.depNames(`${ctl[o].Depends || ""},${ctl[o].Recommends || ""}`).some((d) => provides(n).includes(d)));
      let grew = true;
      while (grew) {
        grew = false;
        for (const r of [...removing]) {
          for (const d of P2.depNames(`${ctl[r]?.Depends || ""},${ctl[r]?.Recommends || ""}`)) {
            const cand = Object.keys(ctl).find((c) => c === d);
            if (!cand || removing.has(cand) || isBase(cand)) continue;
            const ownContent = P2.isContent(ctl[cand]) && P2.depNames(ctl[r]?.Recommends).includes(cand);
            const auto = opts.autoremove && ctl[cand]["Auto-Installed"] === "yes";
            if ((ownContent || auto) && !neededBy(cand).length) {
              removing.add(cand);
              grew = true;
            }
          }
        }
      }
      const extra = [...removing].filter((n) => !names.includes(n));
      if (extra.length) log(`Also removing what nothing else needs: ${extra.join(", ")}`);
      let restart = "none";
      for (const n of removing) {
        const want = ctl[n]?.Restart || "none";
        if (RESTART_RANK[want] > RESTART_RANK[restart]) restart = want;
      }
      const order = [];
      const pending = new Set(removing);
      const gives2 = (n) => [n, ...P2.depNames(ctl[n]?.Provides)];
      while (pending.size) {
        const next = [...pending].find((n) => ![...pending].some((o) => o !== n && P2.depNames(`${ctl[o]?.Depends || ""},${ctl[o]?.Recommends || ""}`).some((d) => gives2(n).includes(d)))) || [...pending][0];
        order.push(next);
        pending.delete(next);
      }
      const steps = [...order.filter((n) => !P2.isContent(ctl[n] || {})), ...order.filter((n) => P2.isContent(ctl[n] || {}))].map((n) => [n]);
      let failed = false;
      for (const step of steps) {
        const r = await t.opkg(`remove ${step.join(" ")}`);
        log(indent(r.out));
        if (r.code !== 0) {
          failed = true;
          break;
        }
      }
      await t.linkContent();
      const after = await t.installed();
      const gone = Object.keys(inst).filter((n) => !after[n]);
      if (failed || order.some((n) => after[n])) throw new UserError(`opkg failed; see above.${gone.length ? ` Removed anyway: ${gone.join(", ")}` : ""}`);
      if (gone.length) await setOrigins(t, Object.fromEntries(gone.map((n) => [n, null])));
      return { restart, removed: gone };
    }
    function isBase(n) {
      return n === "console-base" || /^console-[a-z]+-[a-z]+$/.test(n);
    }
    async function list(t, log) {
      await requireSetUp(t);
      const inst = await t.installed();
      const origins = await getOrigins(t);
      const rows = [];
      for (const [n, f] of Object.entries(inst).sort(([a], [b]) => a.localeCompare(b))) {
        const ctl = P2.parseControl(await t.controlOf(n, f.dest) || "");
        rows.push([n, f.Version, f.dest, isBase(n) ? "" : origins[n] || "local", ctl["Display-Name"] || ""]);
      }
      const heads = ["Package", "Version", "Where", "From", "Name"];
      const w = [0, 1, 2, 3].map((i) => Math.max(...rows.map((r) => r[i].length), heads[i].length));
      log(heads.map((h, i) => i < 4 ? h.padEnd(w[i]) : h).join("  "));
      for (const r of rows) log(r.map((v, i) => i < 4 ? v.padEnd(w[i]) : v).join("  ").trimEnd());
      if (!t.driveRoot && t.media) log(`
A drive is mounted at ${t.media} but has no hakchi folder, so it isn't used.`);
      return rows;
    }
    function builtPackages(dir) {
      if (!fs2.existsSync(dir)) return [];
      return P2.packageFiles(dir).map((f) => {
        try {
          const p = P2.readCpkg(fs2.readFileSync(path2.join(dir, f)), f);
          return { name: p.control.Package, version: p.control.Version, arch: p.control.Architecture, console: p.control.Console || "", display: p.control["Display-Name"] || "", file: f };
        } catch (e) {
          return { name: f, version: "?", arch: "?", console: "", display: `can't be read: ${e.message}`, file: f };
        }
      });
    }
    async function listBuilt(dir, t, log) {
      const built = builtPackages(dir);
      if (!built.length) {
        log(`No .cpkg files in ${dir}`);
        return [];
      }
      const inst = t ? await t.installed() : null;
      const state = (b) => {
        if (!inst) return "";
        const have = inst[b.name];
        if (!have) return "not installed";
        if (have.Version === b.version) return "installed";
        return olderThan(have.Version, b.version) ? `older installed (${have.Version})` : `newer installed (${have.Version})`;
      };
      const rows = built.map((b) => [b.name, b.version, b.console || "all", ...inst ? [state(b)] : [], b.display]);
      const heads = ["Package", "Version", "Console", ...inst ? ["On the console"] : [], "Name"];
      const w = heads.slice(0, -1).map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
      log(`Built packages in ${dir}:`);
      log(heads.map((h, i) => i < w.length ? h.padEnd(w[i]) : h).join("  "));
      for (const r of rows) log(r.map((v, i) => i < w.length ? v.padEnd(w[i]) : v).join("  ").trimEnd());
      if (!inst) log("\n(Add --check, with a console connected, to see which are installed.)");
      return rows;
    }
    function builtFiles(dir, names) {
      const out = [];
      if (!fs2.existsSync(dir)) return out;
      for (const f of fs2.readdirSync(dir)) {
        const full = path2.join(dir, f);
        const isDir = fs2.statSync(full).isDirectory();
        let name = null;
        if (P2.PKG_FILE.test(f)) name = f.split("_")[0];
        else if (/\.conversion\.txt$/.test(f)) name = f.replace(/\.conversion\.txt$/, "");
        else if (isDir && fs2.existsSync(path2.join(full, "CONTROL", "control"))) name = f;
        else if (f === "conversion-summary.txt" && !names) name = "*";
        if (!name) continue;
        if (names && !names.some((n) => name === n || name === `${n}-content`)) continue;
        out.push({ name, path: full, isDir });
      }
      return out;
    }
    async function info(t, name, log) {
      await requireSetUp(t);
      const inst = await t.installed();
      if (!inst[name]) throw new UserError(notInstalled(name, inst));
      const ctl = await t.controlOf(name, inst[name].dest);
      log((ctl || "").trim());
      log(`Installed in: ${inst[name].dest}`);
      const files = await t.fileList(name, inst[name].dest);
      log(`Files (${files.length}):`);
      for (const f of files) log(`  ${f}`);
    }
    async function uninstallTool(t, log) {
      if (!await t.isSetUp()) {
        log("opkg is not set up on this console; nothing to remove.");
        return;
      }
      await t.writeConf();
      const inst = await t.installed();
      const others = Object.keys(inst).filter((n) => !isBase(n));
      if (others.length) throw new UserError(`Remove these packages first: ${others.join(", ")}`);
      const base = Object.keys(inst).sort((a, b) => (a === "console-base") - (b === "console-base"));
      for (const n of base) {
        const r = await t.opkg(`remove --force-removal-of-essential-packages ${n}`);
        if (r.code !== 0) throw new UserError(`Removing ${n} failed:
${r.out}`);
      }
      await t.sh(`rm -rf ${q(t.sys(TOOL))} ${q(t.sys(DB))} ${q(t.sys(CONTENT))} ${q(t.sys("/var/content"))}${t.driveRoot ? " " + q(t.driveRoot) : ""}`);
      log("Removed opkg, the console base and the package database from the console.");
    }
    async function scanPaths(t, outDir, log) {
      const PATHS = require_paths();
      const type = await t.consoleType();
      if (!type) throw new UserError("Couldn't tell which console this is (hakchi didn't report a console type)");
      const family = P2.CONSOLE_TYPES[type];
      const ui = PATHS.UI_DIRS[type];
      log(`Console type: ${type}`);
      const clover = (await t.sh(`cat ${q(t.sys("/etc/clover/ui"))} 2>/dev/null`)).stdout.trim();
      const dirs = (await t.sh(`ls -d ${q(t.sys("/usr/share/clover-ui"))} ${t.sys("/usr/share/ui")}/* 2>/dev/null`)).stdout.split("\n").map((l) => l.trim()).filter(Boolean).map((d) => t.sysroot === "/" ? d : d.slice(t.sysroot.length));
      log(`Menu folders on this console: ${dirs.join(", ") || "none"}${clover ? ` (/etc/clover/ui says "${clover}")` : ""}`);
      const lines = [`# cpkg-installer ${require_package2().version} paths --scan`, `type ${type}`, `etc/clover/ui ${clover || "-"}`, `menu folders ${dirs.join(" ") || "-"}`];
      if (!ui) {
        log(`The database has no menu folder for ${type}.`);
      } else if (!dirs.includes(ui.dir)) {
        log(`WRONG  the database says the menu is in ${ui.dir} (${ui.source}), but there's no such folder here`);
      } else {
        log(`ok     the menu is in ${ui.dir}, as the database says (${ui.source}${ui.source === "assumed" ? "; now seen" : ""})`);
      }
      const scanDir = ui && dirs.includes(ui.dir) ? ui.dir : dirs.find((d) => d !== "/usr/share/clover-ui") || dirs[0];
      if (scanDir) {
        const r = await t.sh(`cd ${q(t.sys(scanDir))} && find . 2>/dev/null`);
        const have = new Set(r.stdout.split("\n").map((l) => l.trim().replace(/^\.\/?/, "")).filter(Boolean));
        lines.push("", `## ${scanDir}`, ...[...have].sort());
        const def = PATHS.UI_TYPE_FILES[type] || PATHS.UI_FILES[family];
        if (def) {
          let good = 0;
          for (const [p, source] of def.entries) {
            const rel = p.replace(/\/$/, "");
            if (have.has(rel)) good++;
            else log(`WRONG  ${scanDir}/${p} is in the database (${source}) but not here`);
          }
          log(`ok     ${good} of ${def.entries.length} known ${PATHS.UI_TYPE_FILES[type] ? type : family} menu paths are here`);
          for (const c of def.closed) {
            const known = new Set(def.entries.map(([p]) => p).filter((p) => p.startsWith(c) && p.length > c.length).map((p) => c + p.slice(c.length).split("/")[0]));
            const extra = [...have].filter((p) => p.startsWith(c) && p.length > c.length && !p.slice(c.length).includes("/") && !known.has(p));
            for (const x of extra) log(`NEW    ${scanDir}/${x} isn't in the database (which says it knows everything in ${c})`);
          }
        }
        log(`${have.size} paths in ${scanDir}`);
      }
      const file = path2.join(outDir, `ui-${type}.txt`);
      fs2.writeFileSync(file, lines.join("\n") + "\n");
      log(`Saved the listing as ${file}: share it to add this console's paths to the database.`);
    }
    module2.exports = { check, build, setup, install, remove, list, info, uninstallTool, scanPaths, baseOutdated, updateBase, notInstalled, findLeftovers, moveLeftovers, builtPackages, listBuilt, builtFiles, getOrigins, setOrigins, coversOf, checkCovers, bindMounts, isBase, RESERVED: RESERVED2, UserError };
  }
});

// src/ci.js
var fs = require("fs");
var os = require("os");
var path = require("path");
var zlib = require("zlib");
var crypto = require("crypto");
var { execFileSync } = require("child_process");
var { pathToFileURL } = require("url");
var P = require_package();
var R = require_repo();
var { checkPaths } = require_policy();
var { RESERVED } = require_commands();
var UI = require_paths();
var DIR = "cpkg";
var MAX_MB = 95;
var SCRIPTS = ["preinst", "postinst", "prerm", "postrm"];
var sha256 = (b) => crypto.createHash("sha256").update(b).digest("hex");
var lower = (s) => String(s).toLowerCase();
var readText = (f) => fs.existsSync(f) ? fs.readFileSync(f, "utf8") : null;
var MOUNTS = ["/", "/var/lib", "/usr/share/games", "/var/lib/clover/profiles/0"].map((p) => ({ path: p, type: "bind", device: "games and saves" }));
function listFolder(dir, rel = "") {
  const out = [];
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const p = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...listFolder(dir, p));
    else out.push({ path: p, full: path.join(dir, p), bad: !e.isFile() });
  }
  return out;
}
function loadCpkg(root) {
  const base = path.join(root, DIR);
  const packages = /* @__PURE__ */ new Map();
  const stray = [];
  if (!fs.existsSync(base)) return { packages, stray };
  if (!fs.lstatSync(base).isDirectory()) return { packages, stray: [DIR] };
  const get = (id) => {
    if (!packages.has(id)) packages.set(id, { dir: null, files: [], metaText: null, hash: null });
    return packages.get(id);
  };
  for (const e of fs.readdirSync(base, { withFileTypes: true })) {
    const full = path.join(base, e.name);
    if (e.isDirectory()) {
      const p = get(e.name);
      p.dir = full;
      p.files = listFolder(full);
      p.hash = folderHash(p.files);
    } else if (e.isFile() && e.name.endsWith(".json")) get(e.name.slice(0, -5)).metaText = fs.readFileSync(full, "utf8");
    else if (e.name !== ".gitkeep" || !e.isFile()) stray.push(`${DIR}/${e.name}`);
  }
  return { packages, stray };
}
function folderHash(files) {
  const lines = files.map((f) => `${f.path}\0${f.bad ? "link" : sha256(fs.readFileSync(f.full))}`).sort();
  return sha256(lines.join("\n"));
}
function buildCopy(dir) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cpkg-build-"));
  try {
    fs.cpSync(dir, path.join(tmp, "p"), { recursive: true });
    return P.buildFolder(path.join(tmp, "p"));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
function parseMeta(rules, text, id) {
  let m;
  try {
    m = JSON.parse(text);
  } catch {
    return { error: `${DIR}/${id}.json isn't valid JSON.` };
  }
  if (!m || typeof m !== "object" || Array.isArray(m)) return { error: `${DIR}/${id}.json must be a JSON object.` };
  const r = rules.parseMeta(JSON.stringify({ ...m, version: "0" }), id);
  return r.error ? { error: r.error.split(rules.metaPath(id)).join(`${DIR}/${id}.json`) } : { maintainers: r.meta.maintainers };
}
var tagOf = (control) => `${control.Package}_${control.Version}`;
function checkFolder(id, pkg, { maxMB = MAX_MB } = {}) {
  const errors = [];
  const warnings = [];
  const notes = [];
  const at = `${DIR}/${id}`;
  for (const f of pkg.files.filter((x) => x.bad)) errors.push(`${at}/${f.path} is a link. List links in CONTROL/symlinks instead, one "path -> target" per line.`);
  if (errors.length) return { errors, warnings, notes, built: [] };
  if (!pkg.files.some((f) => f.path === "CONTROL/control")) return { errors: [`${at} has no CONTROL/control file.`], warnings, notes, built: [] };
  const control = P.parseControl(fs.readFileSync(path.join(pkg.dir, "CONTROL", "control"), "utf8"));
  if (control.Package !== id) errors.push(`${at}: CONTROL/control says Package: ${control.Package || "(nothing)"}. The folder must have the package's name.`);
  const v = control.Version || "";
  if (!/^[0-9][A-Za-z0-9.-]*$/.test(v) || /\.\.|\.$|\.lock$/.test(v)) errors.push(`${at}: Version "${v}" can't be published. Start with a digit and use only letters, digits, dots and hyphens.${/~local/.test(v) ? " (~local marks a build made on your PC.)" : ""}`);
  if (errors.length) return { errors, warnings, notes, control, built: [] };
  let built;
  try {
    built = buildCopy(pkg.dir);
  } catch (e) {
    return { errors: [`${at} doesn't build: ${e.message.split(pkg.dir).join(at)}`], warnings, notes, control, built: [] };
  }
  for (const b of built) {
    const read = P.readCpkg(b.cpkg, b.fileName);
    if (b.cpkg.length > maxMB * 1024 * 1024) errors.push(`${b.fileName} is ${(b.cpkg.length / 1048576).toFixed(1)} MB; this repository takes packages up to ${maxMB} MB.`);
    for (const i of P.checkPackage(read)) (i.level === "error" ? errors : warnings).push(`${b.control.Package}: ${i.text}`);
    if (P.isContent(read.control)) continue;
    const paths = P.installedPaths(read);
    const say = new Set(checkPaths(paths, MOUNTS).map((x) => x.reason));
    for (const p of paths) {
      const r = RESERVED.find(([pre]) => p === pre || p.startsWith(pre + "/"));
      if (r) say.add(`${p} is ${r[1]}`);
      if (p.startsWith("/var/lib/clover/")) say.add(`${p} is in the console's data folder (saves and game flags). Put it there from a postinst, only when it's missing`);
      for (const [type, files] of Object.entries(UI.UI_TYPE_FILES || {})) {
        const ui = (UI.UI_DIRS[type] || {}).dir;
        if (ui && p.startsWith(ui + "/") && files.entries.some(([f]) => f === p.slice(ui.length + 1))) {
          say.add(`${p} is one of the ${type} menu's own files. Lay yours over it at boot instead (convert does this)`);
          break;
        }
      }
    }
    errors.push(...[...say].slice(0, 20).map((t) => `${b.control.Package}: ${t}.`));
    if (say.size > 20) errors.push(`${b.control.Package}: and ${say.size - 20} more paths like these.`);
    for (const n of SCRIPTS) {
      if (/^\s*rm\s.*\/usr\/share\/(clover-ui|ui)\b/m.test(String(read.controlFiles[n] || ""))) errors.push(`${b.control.Package}: CONTROL/${n} deletes files in the console's menu folder. If cpkg-installer's convert made it, convert again with 0.33.0 or later.`);
    }
    const runs = [
      ...SCRIPTS.filter((s) => read.controlFiles[s]).map((s) => `CONTROL/${s}`),
      ...read.data.filter((e) => e.type === "file" && /^(\.\/)?etc\/(init\.d|console\/boot\.d|preinit\.d)\//.test(e.path)).map((e) => e.path.replace(/^\.\//, ""))
    ];
    const elf = read.data.filter((e) => e.data && e.data.length > 4 && e.data.readUInt32BE(0) === 2135247942).length;
    if (runs.length) notes.push(`${b.control.Package} runs scripts as root: ${runs.map((x) => `\`${x}\``).join(", ")}.`);
    if (elf) notes.push(`${b.control.Package} holds ${elf} compiled program or library file${elf > 1 ? "s" : ""}, which can't be read in review.`);
  }
  return { errors, warnings, notes, control, built };
}
function registryOf(rules, root, cpkg) {
  const existing = /* @__PURE__ */ new Map();
  const dir = path.join(root, "packages");
  if (fs.existsSync(dir)) {
    for (const f of fs.readdirSync(dir)) if (/\.(hmod|clvg)$/i.test(f)) existing.set(f, { metaText: readText(path.join(dir, `${f}.json`)) });
  }
  for (const [id, p] of cpkg) {
    if (!p.dir || id.startsWith("unknown.")) continue;
    const m = p.metaText == null ? {} : parseMeta(rules, p.metaText, id);
    existing.set(id, { metaText: m.maintainers ? JSON.stringify({ version: "0", maintainers: m.maintainers }) : null });
  }
  const ns = rules.parseNamespaces(readText(path.join(root, "namespaces.json")));
  return { registry: rules.namespaceRegistry(existing, ns.namespaces), reserved: ns.reserved, error: ns.error };
}
function checkCpkg({ rules, base, head, author, config = {} }) {
  const errors = [];
  const warnings = [];
  const approvals = [];
  const notes = [];
  const changes = [];
  const same = (a, b) => {
    const x = rules.person(a);
    const y = rules.person(b);
    return x.id && y.id ? x.id === y.id : lower(x.login) === lower(y.login);
  };
  const isIn = (who2, list) => list.some((x) => same(who2, x));
  const tell = (list) => list.map((p) => `${p.login}${p.id ? ` (GitHub ID ${p.id})` : " (no GitHub ID recorded)"}`).join("; ");
  const isAdmin = isIn(author, config.admins || []);
  const who = rules.person(author).login;
  const before = loadCpkg(base);
  const after = loadCpkg(head);
  const reg = registryOf(rules, base, before.packages);
  if (reg.error) errors.push(reg.error);
  for (const s of after.stray) errors.push(`${s} doesn't belong there. ${DIR}/ holds one folder per package and its .json.`);
  for (const id of [.../* @__PURE__ */ new Set([...before.packages.keys(), ...after.packages.keys()])].sort()) {
    const was = before.packages.get(id);
    const now = after.packages.get(id);
    const old = was && was.dir ? was : null;
    if (old && now && old.hash === now.hash && old.metaText === now.metaText) continue;
    const oldMeta = old && old.metaText != null ? parseMeta(rules, old.metaText, id) : {};
    const owners = oldMeta.maintainers || [];
    if (!now) {
      if (!isAdmin && !isIn(author, owners)) errors.push(`${who} can't ask to remove ${id}; only its maintainers (${rules.names(owners) || "none listed"}) can.`);
      else approvals.push(`${id} would be removed. Its releases stay on GitHub, but it leaves the index.`);
      changes.push({ id, action: "removed" });
      continue;
    }
    if (!now.dir) {
      errors.push(`${DIR}/${id}.json has no ${DIR}/${id}/ folder next to it.`);
      continue;
    }
    if (now.metaText == null) {
      errors.push(`${DIR}/${id}/ needs ${DIR}/${id}.json next to it: { "maintainers": [{ "login": "${who}" }] }`);
      continue;
    }
    const meta = parseMeta(rules, now.metaText, id);
    if (meta.error) {
      errors.push(meta.error);
      continue;
    }
    const idErrors = rules.idFormatErrors(id);
    if (idErrors.length) {
      errors.push(...idErrors);
      continue;
    }
    if (!old) {
      if (!isAdmin && !isIn(author, meta.maintainers)) errors.push(`${id} is new, so ${who} must be listed in its maintainers.`);
      if (id.startsWith("unknown.")) approvals.push(`${id} has no known author. Check that it may be shared, and that nobody has published it under their own name.`);
      else {
        const r2 = rules.checkNewId(id, { author, isAdmin, registry: reg.registry, reserved: reg.reserved });
        errors.push(...r2.errors);
        approvals.push(...r2.approvals);
      }
      const others = meta.maintainers.filter((p) => !same(author, p));
      if (others.length) approvals.push(`${id} also lists ${tell(others)} as maintainers. Merge only if they agreed.`);
    } else {
      if (!isAdmin && !isIn(author, owners)) errors.push(`${id} belongs to ${rules.names(owners) || "someone else"}. Ask them to add ${who} as a maintainer.`);
      const key = (p) => `${lower(p.login)}#${p.id || ""}`;
      const added = meta.maintainers.filter((p) => !owners.some((o) => key(o) === key(p)));
      const gone = owners.filter((p) => !meta.maintainers.some((o) => key(o) === key(p)));
      if (added.length || gone.length) approvals.push(`${id} changes its maintainers.${added.length ? ` Adds ${tell(added)}.` : ""}${gone.length ? ` Removes ${tell(gone)}.` : ""}`);
      if (old.hash === now.hash) {
        changes.push({ id, action: "maintainers changed" });
        continue;
      }
    }
    const r = checkFolder(id, now, { maxMB: Number(config.maxPackageMB) || MAX_MB });
    errors.push(...r.errors);
    warnings.push(...r.warnings);
    notes.push(...r.notes);
    now.built = r.built;
    const version = r.control && r.control.Version;
    let from = null;
    if (old) {
      from = P.parseControl(readText(path.join(old.dir, "CONTROL", "control")) || "").Version || null;
      if (from && version && R.compareVersions(version, from) <= 0) errors.push(`${id} is already published at version ${from}. Raise Version in CONTROL/control above it (for a repackaging without a new release from the author, add a revision: ${from.replace(/-r\d+$/, "")}-r${Number((from.match(/-r(\d+)$/) || [])[1] || 0) + 1}).`);
    }
    changes.push({ id, action: old ? "updated" : "added", version, from, files: r.built.map((b) => `${b.fileName} (${b.cpkg.length.toLocaleString("en-US")} bytes)`) });
  }
  if (changes.length) {
    const offered = /* @__PURE__ */ new Map();
    const provided = /* @__PURE__ */ new Set();
    for (const [id, p] of after.packages) {
      if (!p.dir) continue;
      const c = P.parseControl(readText(path.join(p.dir, "CONTROL", "control")) || "");
      for (const n of [id, ...c["Data-Paths"] ? [`${id}-content`] : []]) {
        if (offered.has(n)) errors.push(`${id} and ${offered.get(n)} would both make a package called ${n}.`);
        offered.set(n, id);
      }
      P.depNames(c.Provides).forEach((n) => provided.add(n));
    }
    for (const [id, p] of after.packages) for (const b of p.built || []) {
      for (const alt of String(b.control.Depends || "").split(",").map((s) => s.trim()).filter(Boolean)) {
        const ns = P.depNames(alt);
        if (!ns.some((n) => offered.has(n) || provided.has(n) || n.startsWith("console-"))) warnings.push(`${id} depends on ${ns.join(" or ")}, which isn't in this repository. It can only be installed when another source has it.`);
      }
    }
  }
  return { errors, warnings: [...new Set(warnings)], approvals, notes, changes };
}
function report(r, who) {
  if (!r.changes.length && !r.errors.length) return "## .cpkg packages\n\nNo .cpkg packages change here.\n";
  const out = [`## .cpkg package check for ${who}`, ""];
  if (r.changes.length) {
    out.push("| Package | Change | Builds |", "|---|---|---|");
    for (const c of r.changes) out.push(`| \`${c.id}\` | ${c.action}${c.version ? ` \u2192 ${c.version}` : ""}${c.from ? ` (was ${c.from})` : ""} | ${(c.files || []).join("<br>")} |`);
    out.push("");
  }
  for (const [title, list] of [["Must fix", r.errors], ["Needs admin approval", r.approvals], ["For the reviewer", r.notes], ["Warnings", r.warnings]]) {
    if (list.length) out.push(`### ${title}`, ...list.map((x) => `- ${x}`), "");
  }
  if (!r.errors.length) out.push("All .cpkg checks passed.");
  return out.join("\n") + "\n";
}
function split({ rules, base, head }) {
  const cpkg = loadCpkg(base).packages;
  const all = registryOf(rules, base, cpkg).registry;
  const others = registryOf(rules, base, /* @__PURE__ */ new Map()).registry;
  const file = path.join(base, "namespaces.json");
  const was = readText(file);
  const headWas = readText(path.join(head, "namespaces.json"));
  let ns = {};
  try {
    ns = JSON.parse(was || "{}");
  } catch {
    ns = null;
  }
  const extra = [...all].filter(([k, e]) => !others.has(k) && e.owners.length);
  if (ns && extra.length) {
    ns.namespaces = { ...ns.namespaces || {} };
    for (const [, e] of extra) ns.namespaces[e.name] = e.owners.map((o) => rules.person(o).login);
    const text = JSON.stringify(ns, null, 2) + "\n";
    fs.writeFileSync(file, text);
    if (headWas === was) fs.writeFileSync(path.join(head, "namespaces.json"), text);
  }
  for (const d of [base, head]) fs.rmSync(path.join(d, DIR), { recursive: true, force: true });
  return extra.map(([, e]) => e.name);
}
function ghReleases(repo) {
  const gh = (...args) => execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 });
  return {
    /** The release's file names, or null when there's no such (published) release. */
    assets(tag) {
      try {
        return JSON.parse(gh("api", `repos/${repo}/releases/tags/${tag}`)).assets.map((a) => a.name);
      } catch (e) {
        if (/HTTP 404/.test(String(e.stderr))) return null;
        throw new Error(`couldn't ask GitHub about the release ${tag}: ${String(e.stderr || e.message).trim()}`);
      }
    },
    read(tag, name) {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cpkg-rel-"));
      try {
        gh("release", "download", tag, "-R", repo, "-p", name, "-D", tmp);
        return fs.readFileSync(path.join(tmp, name));
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    },
    /** gh uploads the files to a draft and publishes it last, so a release is never half there. */
    create(tag, { files, commit, title, notes }) {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cpkg-rel-"));
      try {
        for (const f of files) fs.writeFileSync(path.join(tmp, f.name), f.data);
        fs.writeFileSync(path.join(tmp, "notes"), notes);
        gh("release", "create", tag, ...files.map((f) => path.join(tmp, f.name)), "-R", repo, "--target", commit, "--title", title, "--notes-file", path.join(tmp, "notes"), "--latest=false");
      } catch (e) {
        throw new Error(`couldn't publish the release ${tag}: ${String(e.stderr || e.message).trim()}`);
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    }
  };
}
function publish({ root, out, commit, releases, downloadBase, config = {}, log = () => {
} }) {
  const problems = [];
  const stanzas = [];
  const released = [];
  for (const [id, pkg] of [...loadCpkg(root).packages].sort(([a], [b]) => a < b ? -1 : 1)) {
    try {
      if (!pkg.dir) throw new Error(`${DIR}/${id}.json has no folder next to it`);
      const r = checkFolder(id, pkg, { maxMB: Number(config.maxPackageMB) || MAX_MB });
      if (r.errors.length) throw new Error(r.errors.join(" "));
      const tag = tagOf(r.control);
      const infoName = `${tag}.json`;
      let info;
      const assets = releases.assets(tag);
      if (assets) {
        if (!assets.includes(infoName)) throw new Error(`the release ${tag} has no ${infoName}, so it wasn't made by this workflow. Delete it to publish the version again, or raise the version`);
        info = JSON.parse(releases.read(tag, infoName).toString("utf8"));
        if (info.source !== pkg.hash) {
          problems.push(`${id}: its files changed after ${r.control.Version} was released. The released files stay as they are; raise the version to publish the change.`);
        }
      } else {
        const entries = r.built.map((b) => ({
          control: b.control,
          Filename: `${downloadBase}/${tag}/${b.fileName}`,
          Size: String(b.cpkg.length),
          MD5Sum: crypto.createHash("md5").update(b.cpkg).digest("hex"),
          SHA256sum: sha256(b.cpkg)
        }));
        info = { package: id, version: r.control.Version, commit, source: pkg.hash, index: R.indexText(entries, { "Source-Commit": commit }) };
        releases.create(tag, {
          files: [...r.built.map((b) => ({ name: b.fileName, data: b.cpkg })), { name: infoName, data: JSON.stringify(info, null, 2) + "\n" }],
          commit,
          title: `${r.control["Display-Name"] || id} ${r.control.Version}`,
          notes: `${String(r.control.Description || "").split("\n").map((l) => l.trim()).join("\n")}

Built from \`${DIR}/${id}\` at ${commit}.

${r.built.map((b) => `- \`${b.fileName}\` SHA-256 \`${sha256(b.cpkg)}\``).join("\n")}
`
        });
        released.push(tag);
        log(`Released ${tag}`);
      }
      stanzas.push(info.index.trimEnd());
    } catch (e) {
      problems.push(`${id}: ${e.message}`);
    }
  }
  const text = stanzas.length ? stanzas.join("\n\n") + "\n" : "";
  const dir = path.join(out, DIR);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "Packages"), text);
  fs.writeFileSync(path.join(dir, "Packages.gz"), zlib.gzipSync(Buffer.from(text)));
  log(`Wrote ${DIR}/Packages: ${R.parseIndex(text).filter((c) => c.Package).length} package(s), ${released.length} new release(s)`);
  return { problems, released };
}
async function main(argv) {
  const cmd = argv[0];
  const o = {};
  for (let i = 1; i < argv.length; i += 2) o[argv[i].replace(/^--/, "")] = argv[i + 1];
  const need = (...k) => {
    const m = k.filter((x) => !o[x]);
    if (m.length) throw new Error(`Missing ${m.map((x) => `--${x}`).join(", ")}`);
  };
  const loadRules = () => import(pathToFileURL(path.resolve(o.rules)).href);
  const configOf = (dir) => JSON.parse(readText(path.join(dir, "repo.json")) || "{}");
  if (cmd === "check") {
    need("base", "head", "rules", "author");
    const author = { login: o.author, id: o["author-id"] };
    const r = checkCpkg({ rules: await loadRules(), base: o.base, head: o.head, author, config: configOf(o.base) });
    const text = report(r, o.author);
    process.stdout.write(text);
    if (o.summary) fs.appendFileSync(o.summary, text);
    return r.errors.length ? 1 : 0;
  }
  if (cmd === "split") {
    need("base", "head", "rules");
    split({ rules: await loadRules(), base: o.base, head: o.head });
    return 0;
  }
  if (cmd === "publish") {
    need("repo", "out", "problems");
    const repo = process.env.GITHUB_REPOSITORY;
    const commit = process.env.GITHUB_SHA;
    if (!repo || !commit) throw new Error("GITHUB_REPOSITORY and GITHUB_SHA must be set (GitHub Actions sets them)");
    const r = publish({
      root: o.repo,
      out: o.out,
      commit,
      config: configOf(o.repo),
      releases: ghReleases(repo),
      log: console.log,
      downloadBase: `${process.env.GITHUB_SERVER_URL || "https://github.com"}/${repo}/releases/download`
    });
    fs.writeFileSync(o.problems, r.problems.map((p) => `${p.replace(/\n/g, " ")}
`).join(""));
    return 0;
  }
  throw new Error("Usage: cpkg-ci check | split | publish");
}
if (require.main === module) {
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  }, (e) => {
    console.error(e.message);
    process.exitCode = 2;
  });
}
module.exports = { loadCpkg, checkFolder, checkCpkg, split, publish, report };
