// Jalankan: npm test
// Memuat main.js di vm dengan electron & kartu jaringan palsu, lalu menguji alur download
// terhadap server ELIXS tiruan (login HMAC-MD5, 3 halaman log, session kick) di loopback 127.0.x.x.
const vm = require("vm");
const fs = require("fs");
const path = require("path");
const http = require("http");
const crypto = require("crypto");
const os = require("os");
const { createRequire } = require("module");

const PROJECT = path.join(__dirname, "..");
const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), "electrolog-test-"));
const DIRS = { desktop: path.join(SCRATCH, "desktop"), userData: path.join(SCRATCH, "userData"), app: path.join(SCRATCH, "app") };
Object.values(DIRS).forEach((d) => fs.mkdirSync(d, { recursive: true }));

let fakeNics = [];
let nicError = null; // simulasi GetAdaptersAddresses gagal (mis. banyak adaptor, adaptor DHCP sedang berganti status)
const handlers = {};
const toasts = [];
const fakeElectron = {
  app: {
    getPath: (n) => DIRS[n] || SCRATCH, isPackaged: false, getAppPath: () => DIRS.app, getVersion: () => "1.1.0",
    setAppUserModelId() {}, requestSingleInstanceLock: () => true, whenReady: () => new Promise(() => {}), on() {},
  },
  ipcMain: { handle: (n, fn) => (handlers[n] = fn) },
  Notification: class { constructor(o) { this.o = o; } show() { toasts.push(this.o); } static isSupported() { return true; } },
  BrowserWindow: class {},
};
const realRequire = createRequire(path.join(PROJECT, "main.js"));
const fakeOs = { ...os, networkInterfaces: () => { if (nicError) throw nicError; return { FakeLAN: fakeNics }; } };
const sandbox = {
  require: (m) => (m === "electron" ? fakeElectron : m === "os" ? fakeOs : realRequire(m)),
  process: { argv: ["electron", "."], env: { ProgramData: path.join(SCRATCH, "ProgramData") }, platform: "win32", exit: (c) => { throw new Error("exit " + c); } },
  __dirname: PROJECT, console: { log() {}, warn() {}, error: console.error }, setTimeout, URLSearchParams, Buffer,
};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(PROJECT, "main.js"), "utf8"), sandbox, { filename: "main.js" });
const M = sandbox;

const results = [];
async function test(name, fn) {
  try { await fn(); results.push(["PASS", name]); } catch (e) { results.push(["FAIL", name, e.message]); }
}
function assert(c, msg) { if (!c) throw new Error(msg); }

// ---------- server ELIXS tiruan ----------
const now = new Date();
const today = M.getLocalDateInfo(now);
const yday = M.getLocalDateInfo(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
// Potongan file GDA Vital asli dari perangkat: checksum tiap baris buatan perangkat sendiri, bukan buatan tes
const GDA_HEAD = ["PIWP/ELECTRO CODE 50D", "IundefinedFB", "N0CC1", "F01A7",
  "D00MULAI       SLOT1OK     VO1         VO2         VO3         VO4         VO5         VO6         7C"];
const gda = (records) => [...GDA_HEAD, ...records, "", "END OF DATAC6", "", "", "", ""].join("\r\n");
const GDA_REAL = gda(["0126120111370200007B", "02261201113739020088"]);
const ck = (s) => s + ([...s].reduce((a, ch) => a + ch.charCodeAt(0), 0) & 255).toString(16).toUpperCase().padStart(2, "0");
const gdaWith = (n, time = "120000") => gda(Array.from({ length: n }, (_, i) => ck(`${String(i + 1).padStart(2, "0")}261201${time}0100`)));
function makeDevice(opts = {}) {
  const st = { active: null, n: 0, logins: 0, pagesServed: 0 };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    const cookie = (req.headers.cookie || "").replace("SessionID=", "");
    if (u.pathname === "/login.html") {
      st.n++;
      res.end(`<form><input name="locationID" value="LOC1"><input name="tempSessionID" value="TMP${st.n}"></form>`);
      return;
    }
    if (u.pathname === "/login.cgi") {
      let body = "";
      req.on("data", (d) => (body += d));
      req.on("end", () => {
        const p = new URLSearchParams(body);
        const inner = crypto.createHmac("md5", "LOC1").update("admin").digest("hex").toUpperCase();
        const want = crypto.createHmac("md5", p.get("tempSessionID")).update(inner).digest("hex").toUpperCase();
        if (p.get("hash") !== want) { res.end("bad login"); return; }
        st.logins++;
        st.active = "S" + st.logins; // login baru menendang sesi lama, seperti perangkat asli
        res.setHeader("Set-Cookie", `SessionID=${st.active}; path=/`);
        res.end("ok");
      });
      return;
    }
    if (u.pathname.startsWith("/diagnostics_")) {
      if (cookie !== st.active) { res.writeHead(302, { Location: "/login.html" }); res.end(); return; }
      st.pagesServed++;
      if (opts.kickAfterPages && st.pagesServed === opts.kickAfterPages) st.active = "KICKED";
      // shiftAfter: entri baru membuka halaman baru di perangkat -> semua halaman lama bergeser satu nomor
      const shift = opts.shiftAfter && st.pagesServed > opts.shiftAfter ? 1 : 0;
      const page = Math.min(Math.max(1, Number(u.searchParams.get("page")) - shift), opts.pages || 3);
      const kind = u.searchParams.get("kind");
      // Data Log perangkat asli: judul entri, baris kosong, baris nilai variabel; pemisah baris CRLF
      const lines = opts.recorder && kind === "reclog"
        ? [`Page ${page} of 3`, "", "",
           `${today.todayPrefix} 10:0${page}:05 Non-Vital Recorder Entry`, "", `W${page}N-IND     =F  W${page}R-IND     =T  \r`, "",
           `${yday.todayPrefix} 23:5${page}:00 Vital Recorder Entry`, "", `YDAY${page}       =T  `, "",
           `${today.todayPrefix} 10:0${page}:00 Vital Recorder Entry`, "", `VO${page}         =T  `, ""].map((l) => l.replace(/\r?$/, "\r"))
        : opts.pages === 1
        ? [`${today.todayPrefix} 10:00:00 ${kind} only`]
        : [`${today.todayPrefix} 10:0${page}:00 ${kind} p${page} Temp &gt; 50 &amp; rising`,
           `${yday.todayPrefix} 23:5${page}:00 ${kind} late p${page}`, `01-01-20 00:00:00 old line`];
      const nav = opts.logoutLink ? `<a href="login.html">Logout</a>` : "";
      setTimeout(() => res.end(`<html>${nav}<pre>${lines.join("\n")}</pre></html>`), opts.slowMs || 0);
      return;
    }
    if (u.pathname === "/IXS_Vital_GDA_Data.log" || u.pathname === "/IXS_Non_Vital_GDA_Data.log") {
      if (opts.kickAtGda && !st.gdaKicked) { st.gdaKicked = true; st.active = "KICKED"; }
      if (cookie !== st.active) { res.writeHead(302, { Location: "/login.html" }); res.end(); return; }
      res.end(opts.gda ? opts.gda() : u.pathname.includes("Non_Vital") ? gdaWith(3) : GDA_REAL);
      return;
    }
    res.writeHead(404); res.end();
  });
  return new Promise((r) => server.listen(0, opts.host || "127.0.1.2", () => r({ server, st, port: server.address().port })));
}

function writeConfig(port, ip1Port = port) {
  fs.writeFileSync(path.join(DIRS.app, "config.ini"),
    `[PC]\nip1 = 127.0.1.1\nip2 = 127.0.2.1\n[ELIXS1]\nname = Unit A\nip1 = 127.0.1.2:${ip1Port}\nip2 = 127.0.2.2:${port}\n`);
}
const nic = (address) => ({ address, family: "IPv4", internal: false, netmask: "255.255.255.0" });
const unitDir = (folder) => path.join(DIRS.desktop, "Logs", folder, "Unit_A_127.0.1.2");
const historyFile = () =>
  path.join(SCRATCH, "ProgramData", "ElectroLogIXS", "riwayat", `riwayat-download-${today.folderName.slice(0, 7)}.csv`);
const lastHistoryRow = () => fs.readFileSync(historyFile(), "utf8").trim().split("\r\n").pop();

(async () => {
  // ===== Fungsi murni =====
  await test("config.ini bawaan valid (1 unit, 2 IP PC)", () => {
    const r = M.parseMultiConfigIni(fs.readFileSync(path.join(PROJECT, "config.ini"), "utf8"));
    assert(r.valid && r.units.length === 1 && r.pcIps.length === 2, JSON.stringify(r));
  });
  await test("oktet > 255 ditolak", () => assert(!M.parseMultiConfigIni("[PC]\nip1=1.2.3.400\n[ELIXS1]\nip1=1.2.3.4").valid, "diterima"));
  await test("IP ELIXS == IP PC ditolak", () => assert(!M.parseMultiConfigIni("[PC]\nip1=1.2.3.4\n[ELIXS1]\nip1=1.2.3.4").valid, "diterima"));
  await test("cek subnet /24", () => {
    assert(M.isSameStationSubnet("172.25.4.10", "172.25.4.8"), "same");
    assert(!M.isSameStationSubnet("172.25.4.10", "172.26.4.8"), "diff");
    assert(!M.isSameStationSubnet("172.25.4.10", "172.25.5.8", "255.255.0.0"), "/16 tetap /24");
  });
  await test("nama unit dengan '#' tidak terpotong, komentar ';' dibuang", () => {
    const r = M.parseMultiConfigIni("[PC]\nip1=10.0.0.1 ; LAN utama\n[ELIXS1]\nname = Gardu #1\nip1=10.0.0.2");
    assert(r.valid && r.units[0].name === "Gardu #1", JSON.stringify(r));
  });

  // ===== Migrasi installer =====
  const template = fs.readFileSync(path.join(PROJECT, "config.ini"), "utf8");
  await test("migrasi: template + dirinya sendiri tidak berubah", () => {
    assert(M.buildSmartMergedConfigIni(template, template).replace(/\r\n/g, "\n") === template.replace(/\r\n/g, "\n"), "berubah");
  });
  await test("migrasi: ELIXS2 milik Admin diaktifkan kembali", () => {
    const old = "[PC]\nip1=172.25.9.10\nip2=172.26.9.10\n[ELIXS1]\nip1=172.25.9.8\n[ELIXS2]\nname=B\nip1=172.25.9.9\n";
    const r = M.parseMultiConfigIni(M.buildSmartMergedConfigIni(template, old));
    assert(r.valid && r.units.length === 2 && r.units[1].name === "B" && r.units[0].endpoints.length === 1, JSON.stringify(r));
  });

  // ===== Retensi & versi =====
  await test("retensi hapus > 90 hari, simpan 90 hari", () => {
    const logs = path.join(DIRS.desktop, "Logs");
    ["2026-08-31", "2026-09-01", "notes"].forEach((d) => fs.mkdirSync(path.join(logs, d), { recursive: true }));
    const r = M.cleanupOldLogs(90, new Date(2026, 10, 30, 9));
    assert(r.deletedFolders.join() === "2026-08-31" && fs.existsSync(path.join(logs, "2026-09-01")), JSON.stringify(r));
    fs.rmSync(logs, { recursive: true, force: true });
  });
  await test("instalasi baru tidak dilaporkan 'diperbarui dari v1.0.0'", () => {
    fs.writeFileSync(path.join(DIRS.userData, "Preferences"), "{}");
    const v = M.getVersionAndUpdateInfo(false);
    assert(v.previousVersion === null && v.showUpdateNotification, JSON.stringify(v));
  });

  // ===== End-to-end =====
  fakeNics = [nic("127.0.1.1"), nic("127.0.2.1")];
  const run = () => handlers["start-download"]({ sender: { isDestroyed: () => false, send() {} } });
  const read = (f) => fs.readFileSync(f, "utf8");
  const reset = () => fs.rmSync(path.join(DIRS.desktop, "Logs"), { recursive: true, force: true });

  let d = await makeDevice();
  writeConfig(d.port);
  await test("E2E normal: hanya baris hari ini, entity HTML ter-decode", async () => {
    reset();
    const r = await run();
    assert(r.success && r.unitResults[0].success, r.unitResults[0].error);
    const sys = read(r.unitResults[0].files.system);
    assert(sys.includes("errlog p1") && sys.includes("errlog p3") && !sys.includes("old line") && !sys.includes("late"), sys);
    assert(sys.includes("Temp > 50 & rising"), sys);
    assert(!fs.existsSync(unitDir(yday.folderName)), "folder kemarin dibuat padahal app tidak jalan kemarin");
  });
  await test("riwayat CSV: header sep=; + baris BERHASIL dengan jumlah baris log", () => {
    const lines = fs.readFileSync(historyFile(), "utf8").split("\r\n");
    assert(lines[0] === "sep=;" && lines[1].startsWith("Waktu;Unit;Status"), lines.slice(0, 2).join(" / "));
    const row = lastHistoryRow();
    assert(new RegExp(`^${today.folderName} \\d\\d:\\d\\d:\\d\\d;Unit A;BERHASIL;LAN 1 \\(Utama\\);127\\.0\\.1\\.1;127\\.0\\.1\\.2:${d.port};3;3;3;$`).test(row), row);
  });
  const gdaFile = (name) => path.join(unitDir(today.folderName), `${name}.log`);
  await test("E2E GDA: Vital & Non-Vital tersimpan byte-per-byte seperti dari perangkat, jumlah record benar", async () => {
    reset();
    const u = (await run()).unitResults[0];
    assert(u.success && u.sessionWarnings.length === 0, JSON.stringify(u));
    assert(fs.readFileSync(gdaFile("gda_vital")).equals(Buffer.from(GDA_REAL)), "gda_vital.log beda dengan file perangkat");
    assert(fs.readFileSync(gdaFile("gda_nonvital")).equals(Buffer.from(gdaWith(3))), "gda_nonvital.log beda dengan file perangkat");
    assert(u.lineCounts.gda_vital === 2 && u.lineCounts.gda_nonvital === 3, JSON.stringify(u.lineCounts));
  });
  await test("E2E GDA: unduhan rusak tidak menimpa file lama; log perangkat dimulai ulang -> file lama disimpan dengan nama lain", async () => {
    reset();
    d.server.close();
    let body;
    d = await makeDevice({ gda: () => body });
    writeConfig(d.port);
    const old = gdaWith(5);
    fs.mkdirSync(unitDir(today.folderName), { recursive: true });
    fs.writeFileSync(gdaFile("gda_vital"), old);
    const broken = {
      "putus tepat di batas baris": GDA_REAL.slice(0, GDA_REAL.indexOf("\r\n\r\nEND OF DATA")),
      "1 karakter berubah": GDA_REAL.replace("0200007B", "0300007B"),
    };
    for (const [why, bad] of Object.entries(broken)) {
      body = bad;
      const u = (await run()).unitResults[0];
      assert(u.success && u.lineCounts.data === 3 && fs.existsSync(gdaFile("system")), `${why}: log lain ikut gagal`);
      assert(read(gdaFile("gda_vital")) === old, `${why}: file lama tertimpa`);
      assert(u.sessionWarnings.some((w) => w.startsWith("gda_vital.log tidak diunduh")), `${why}: ${JSON.stringify(u.sessionWarnings)}`);
    }
    const lama = () => fs.readdirSync(unitDir(today.folderName)).filter((f) => /^gda_vital_lama_\d{6}\.log$/.test(f));
    body = gdaWith(7); // bertambah normal (record pertama sama): ditimpa tanpa salinan
    await run();
    assert(read(gdaFile("gda_vital")) === gdaWith(7) && lama().length === 0, `pertumbuhan normal dianggap restart: ${lama()}`);
    // Restart lalu log baru sudah lebih banyak dari yang tersimpan: record lama tetap tidak boleh hilang
    body = gdaWith(9, "130000");
    const u = (await run()).unitResults[0];
    assert(lama().length === 1 && read(path.join(unitDir(today.folderName), lama()[0])) === gdaWith(7), lama().join());
    assert(read(gdaFile("gda_vital")) === body && u.lineCounts.gda_vital === 9, "file baru tidak tersimpan");
    assert(u.sessionWarnings.some((w) => w.includes("dimulai ulang")), JSON.stringify(u.sessionWarnings));
  });
  await test("E2E GDA: sesi ditendang tepat sebelum GDA -> login ulang, file tetap tersimpan", async () => {
    reset();
    d.server.close();
    d = await makeDevice({ kickAtGda: true });
    writeConfig(d.port);
    const u = (await run()).unitResults[0];
    assert(read(gdaFile("gda_vital")) === GDA_REAL && read(gdaFile("gda_nonvital")) === gdaWith(3), "GDA tidak tersimpan");
    assert(u.sessionWarnings.length === 1 && u.sessionWarnings[0].includes("gda_vital.log"), JSON.stringify(u.sessionWarnings));
  });
  await test("E2E: file kemarin (ditulis sebelum 00:00) dilengkapi sekali setelah tengah malam", async () => {
    reset();
    const f = path.join(unitDir(yday.folderName), "system.log");
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, `${yday.todayPrefix} 23:51:00 errlog late p1\n`);
    const before = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 23, 0);
    fs.utimesSync(f, before, before);
    await run();
    assert(read(f).includes("late p3"), read(f));
    fs.writeFileSync(f, "SENTINEL"); // mtime sekarang hari ini -> tidak boleh ditimpa lagi
    await run();
    assert(read(f) === "SENTINEL", "file kemarin ditimpa ulang");
  });
  await test("E2E: isi perangkat lebih pendek tidak menghapus log tersimpan", async () => {
    reset();
    const f = path.join(unitDir(today.folderName), "system.log");
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const saved = Array.from({ length: 10 }, (_, i) => `${today.todayPrefix} 09:0${i}:00 saved`).join("\n");
    fs.writeFileSync(f, saved);
    const r = await run();
    assert(read(f) === saved, "file tertimpa isi yang lebih pendek");
    assert(r.unitResults[0].sessionWarnings.some((w) => w.includes("dipertahankan")), "tidak ada peringatan");
  });
  await test("E2E Data Log: nilai variabel di bawah entri ikut tersimpan, milik hari lain tidak", async () => {
    reset();
    d.server.close();
    d = await makeDevice({ recorder: true });
    writeConfig(d.port);
    const yFile = path.join(unitDir(yday.folderName), "data.log");
    fs.mkdirSync(path.dirname(yFile), { recursive: true });
    fs.writeFileSync(yFile, "");
    const before = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 23, 0);
    fs.utimesSync(yFile, before, before);
    const r = await run();
    assert(r.unitResults[0].success, r.unitResults[0].error);
    const data = read(r.unitResults[0].files.data);
    const p = today.todayPrefix;
    const want = [1, 2, 3].map((n) =>
      `\n--- Page ${n} ---\n${p} 10:0${n}:05 Non-Vital Recorder Entry\n\nW${n}N-IND     =F  W${n}R-IND     =T  \n\n` +
      `${p} 10:0${n}:00 Vital Recorder Entry\n\nVO${n}         =T\n`).join("").replace(/\n/g, "\r\n");
    assert(data === want, JSON.stringify(data));
    assert(lastHistoryRow().endsWith(";3;3;6;"), lastHistoryRow()); // jumlah = entri, bukan baris nilai
    const y = read(yFile);
    assert(y.includes("YDAY2       =T") && !y.includes("VO2") && !y.includes("of 3"), JSON.stringify(y));
  });
  await test("progres: 5 langkah per unit masuk log aktivitas; persen Data Log dari 'Page X of Y' hanya di baris progres", async () => {
    const ev = [];
    await handlers["start-download"]({ sender: { isDestroyed: () => false, send: (_c, p) => ev.push(p) } });
    const steps = ev.filter((p) => !p.live).map((p) => p.message).join("\n");
    assert([1, 2, 3, 4, 5].every((n) => steps.includes(`Langkah ${n}/5`)), steps);
    assert(steps.includes("Terhubung melalui LAN 1 (Utama) (127.0.1.1 → 127.0.1.2:") && steps.includes("GDA Vital tersimpan (2 record"), steps);
    const data = ev.filter((p) => p.live && p.message.includes("Data Log"));
    assert(data.slice(0, 3).map((p) => p.percent).join() === "33,67,100" && data[1].message.includes("halaman 2 dari 3 (67%)"),
      JSON.stringify(data));
    assert(ev.filter((p) => p.live && p.message.includes("System Log")).every((p) => p.percent === undefined), "persen tanpa 'Page X of Y'");
  });
  await test("E2E: nomor halaman bergeser di tengah download -> log tetap lengkap, tanpa halaman ganda", async () => {
    reset();
    d.server.close();
    d = await makeDevice({ shiftAfter: 2 });
    writeConfig(d.port);
    const r = await run();
    assert(r.unitResults[0].success, r.unitResults[0].error);
    for (const type of ["system", "config"]) {
      const text = read(r.unitResults[0].files[type]);
      assert([1, 2, 3].every((n) => text.split(` p${n} `).length === 2), `${type}: ${JSON.stringify(text)}`);
    }
    assert(lastHistoryRow().endsWith(";3;3;3;"), lastHistoryRow());
  });
  await test("editor config: simpan -> langsung berlaku tanpa restart; isi tidak valid ditolak dan file utuh", async () => {
    const file = path.join(DIRS.app, "config.ini");
    const before = read(file);
    const cur = await handlers["read-config"]();
    assert(cur.content === before && path.resolve(cur.path) === path.resolve(file), cur.path);
    const bad = await handlers["save-config"]({}, before.replace("127.0.1.1", "127.0.1.999"));
    assert(!bad.success && bad.error.includes("127.0.1.999") && read(file) === before, JSON.stringify(bad));
    assert(!(await handlers["save-config"]({}, { toString: () => before })).success, "isi non-string diterima");
    const ok = await handlers["save-config"]({}, before.replace("Unit A", "Unit B"));
    assert(ok.success && read(file) === before.replace("Unit A", "Unit B").replace(/\n/g, "\r\n"), JSON.stringify(ok));
    assert((await handlers["get-ip-config"]()).units[0].name === "Unit B", "config baru belum terbaca");
    writeConfig(d.port);
  });
  // Jalur UAC tidak bisa diuji otomatis; yang diuji di sini perintah salinnya sendiri, hanya tanpa elevasi
  await test("editor config: perintah salin jalur Administrator benar untuk path berspasi & karakter khusus", async () => {
    const fnSrc = fs.readFileSync(path.join(PROJECT, "main.js"), "utf8").match(/function copyFileAsAdmin\(src, dst\) \{[\s\S]*?\n\}\r?\n/)[0];
    assert(fnSrc.includes("-Verb RunAs "), "penanda elevasi tidak ditemukan");
    const copy = new Function("execFile", "path", "process", "Buffer", fnSrc.replace("-Verb RunAs ", "") + "; return copyFileAsAdmin;")(
      require("child_process").execFile, path, process, Buffer);
    const dir = path.join(SCRATCH, "dir %x% & (a)'b");
    fs.mkdirSync(dir, { recursive: true });
    const from = path.join(dir, "new config.ini");
    const to = path.join(dir, "config.ini");
    fs.writeFileSync(from, "[PC]\r\nip1 = 10.1.2.3\r\n");
    await copy(from, to);
    assert(fs.existsSync(to) && read(to) === read(from), "file tidak tersalin");
  });
  await test("E2E: halaman log berisi link 'login.html' tetap sukses", async () => {
    d.server.close();
    d = await makeDevice({ logoutLink: true });
    writeConfig(d.port);
    const r = await run();
    assert(r.unitResults[0].success, r.unitResults[0].error);
  });
  await test("E2E: sesi ditendang di tengah download -> login ulang, sukses + peringatan", async () => {
    d.server.close();
    d = await makeDevice({ kickAfterPages: 2 });
    writeConfig(d.port);
    reset();
    const u = (await run()).unitResults[0];
    assert(u.success && u.sessionWarnings.length === 1, JSON.stringify(u));
  });
  await test("E2E: 2 start-download bersamaan memakai 1 proses (1 login, tanpa saling tendang)", async () => {
    d.server.close();
    d = await makeDevice({ slowMs: 30 });
    writeConfig(d.port);
    const [a, b] = await Promise.all([run(), run()]);
    assert(a === b && d.st.logins === 1 && a.unitResults[0].success, `logins=${d.st.logins}`);
  });
  d.server.close();

  d = await makeDevice({ host: "127.0.2.2" });
  writeConfig(d.port, 1); // LAN1 -> port 1 (ditolak)
  await test("E2E failover: LAN1 gagal -> LAN2 sukses, tanpa notifikasi gagal", async () => {
    toasts.length = 0;
    const u = (await run()).unitResults[0];
    // Bukan peringatan di layar (sessionWarnings kosong); alasan LAN 1 gagal tetap tercatat di riwayat CSV
    assert(u.success && u.routeUsed.slotKey === "ip2" && u.sessionWarnings.length === 0, JSON.stringify(u));
    assert(/;LAN 2 \(Cadangan\);.*;Jalur utama gagal \(LAN 1 .*ECONNREFUSED/.test(lastHistoryRow()), lastHistoryRow());
    assert(toasts.length === 0, JSON.stringify(toasts));
  });
  await test("E2E: daftar adaptor Windows error (banyak adaptor) -> tetap download, tidak 'Error aplikasi'", async () => {
    nicError = Object.assign(new Error("uv_interface_addresses returned EAGAIN"), { code: "ERR_SYSTEM_ERROR" });
    try {
      const r = await run();
      assert(r.authorized && r.unitResults[0].success, JSON.stringify(r));
    } finally {
      nicError = null;
    }
  });
  await test("E2E: IP1 PC tidak ada di PC -> langsung LAN 2 tanpa mencoba LAN 1", async () => {
    // 192.0.2.x (TEST-NET) tidak pernah terpasang di PC mana pun
    fs.writeFileSync(path.join(DIRS.app, "config.ini"),
      `[PC]\nip1 = 192.0.2.10\nip2 = 127.0.2.1\n[ELIXS1]\nname = Unit A\nip1 = 192.0.2.8:${d.port}\nip2 = 127.0.2.2:${d.port}\n`);
    const u = (await run()).unitResults[0];
    assert(u.success && u.routeUsed.slotKey === "ip2" && !u.failoverNote && !u.sessionWarnings.length, JSON.stringify(u));
  });
  await test("E2E: IP1 PC terdaftar di Windows tapi tak bisa dipakai (kabel dicabut) -> LAN 2", async () => {
    fakeNics = [nic("192.0.2.10"), nic("127.0.2.1")];
    const u = (await run()).unitResults[0];
    fakeNics = [nic("127.0.1.1"), nic("127.0.2.1")];
    assert(u.success && u.routeUsed.slotKey === "ip2" && !u.failoverNote && !u.sessionWarnings.length, JSON.stringify(u));
  });
  d.server.close();

  await test("E2E: semua jalur mati -> unit gagal + notifikasi OS", async () => {
    toasts.length = 0;
    writeConfig(1, 1);
    const r = await run();
    assert(!r.success && toasts.length === 1 && /gagal/.test(toasts[0].title), JSON.stringify(toasts));
    assert(/;Unit A;GAGAL;-;-;-;-;-;-;LAN 1 .*ECONNREFUSED/.test(lastHistoryRow()), lastHistoryRow());
  });
  await test("E2E: kartu jaringan tidak cocok -> ditolak + notifikasi OS", async () => {
    toasts.length = 0;
    fakeNics = [nic("10.9.9.9")];
    fs.writeFileSync(path.join(DIRS.app, "config.ini"),
      "[PC]\nip1 = 198.51.100.10\nip2 = 203.0.113.10\n[ELIXS1]\nip1 = 198.51.100.8\nip2 = 203.0.113.8\n");
    const r = await run();
    assert(!r.authorized && toasts.length === 1, JSON.stringify(toasts));
    assert(/;-;DITOLAK;-;-;-;-;-;-;Akses Ditolak! PC ini/.test(lastHistoryRow()), lastHistoryRow());
  });
  await test("riwayat CSV: header hanya sekali, 1 baris per kolom, hanya ASCII", () => {
    const text = fs.readFileSync(historyFile(), "utf8");
    const rows = text.trim().split("\r\n").slice(1);
    assert(text.split("sep=;").length === 2, "header ditulis lebih dari sekali");
    assert(rows.every((r) => r.split(";").length === 10), "jumlah kolom tidak konsisten");
    assert(/^[\x20-\x7E\r\n]*$/.test(text), "ada karakter non-ASCII");
  });
  await test("terbuka dari Startup (--autostart): download pertama ditunda 5 menit; dibuka manual: langsung", () => {
    const delay = () => handlers["get-first-run-delay"]();
    assert(delay() === 0, `dibuka manual tetapi ditunda ${delay()} ms`);
    M.process.argv.push("--autostart");
    try {
      assert(delay() === 300000, `--autostart -> ${delay()} ms, harusnya 300000`);
    } finally { M.process.argv.pop(); }
  });

  fs.rmSync(SCRATCH, { recursive: true, force: true });
  for (const [s, n, m] of results) console.log(`${s}  ${n}${m ? "\n      -> " + m : ""}`);
  const failed = results.filter((r) => r[0] === "FAIL").length;
  console.log(`\n${results.length - failed}/${results.length} lulus`);
  process.exit(failed ? 1 : 0);
})();
