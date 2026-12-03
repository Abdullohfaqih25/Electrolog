# Update 1.2.0 — Tab "Laporan Log" (pengganti Report.exe)

> **Status: DITUNDA** (disimpan 2026-12-01). Kode aplikasi sudah dikembalikan ke 1.1.0 lalu diperbarui ke **1.1.5** (perbaikan failover Dual-LAN, nilai variabel Data Log, download GDA Data Log, jalan otomatis setelah login Windows, dan progres download per langkah), lalu kodenya dipecah menjadi modul/kelas di `src/main` dan `src/renderer`. Patch di bawah berbasis 1.1.5 dengan struktur modular tersebut.
> Seluruh perubahan 1.2.0 tersimpan utuh sebagai patch di bagian paling bawah file ini,
> dan bisa diterapkan ulang kapan saja (lihat [Cara menerapkan ulang](#cara-menerapkan-ulang)).

![Tab Laporan Log](screenshots/20-laporan-log.png)

## Isi fitur

- Tab baru **"Laporan Log"** di samping "Download Log". Tab ini menampilkan log VDU (Indikasi, Kontrol, Alarm, file `.wri`/`.dat`) per rentang tanggal dan jam.
  - Menggantikan `E:\PROJECT\REPORT\Report.exe` lama (.NET 2.0 + Crystal Reports, mode 0 / log teks).
- **Filter**:
  - Nama dan Deskripsi, tidak membedakan huruf besar/kecil.
  - Nilai: Semua / 1 / 0 / -1.
  - Batas baris, default 5000.
  - Mode **ELIX VAR**, default aktif.
- **Cetak / simpan PDF** lewat `window.print()` dengan CSS `@media print` berlatar putih.
- **Ekspor CSV** (`sep=;`, ASCII), sama formatnya dengan CSV riwayat download.
- **Cepat untuk folder berukuran GB**:
  - File diurutkan menurut timestamp baris pertamanya.
  - File yang seluruhnya berada di luar rentang dilewati tanpa dibaca.
  - Uji dengan data asli CTRL_LOG: 379 file, hanya 7 yang dibaca, selesai 2,3 detik.
- **Sumber log** diatur Admin di bagian `[LAPORAN]` pada `config.ini`, ditambah tombol "Folder…" untuk memilih folder lain.
- **Daftar kejadian 1/0**:
  - Disimpan di `log_change_to_1.txt` dan `log_change_to_0.txt` di folder instalasi.
  - Bisa diedit Admin tanpa build ulang.
  - Dipertahankan saat upgrade, begitu juga `[LAPORAN]` milik Admin.

## File yang berubah

| File | Perubahan |
|---|---|
| `src/main/report/LogReport.js` (baru) | Kelas `LogReport` (`sources()`, `query()`), fungsi `parseLogTime`, `parseLogLine` |
| `src/main/config/ini.js` | Parsing `[LAPORAN]` di `readRawIni`; `[LAPORAN]` milik Admin dipertahankan di `buildSmartMergedConfigIni` |
| `src/main/app/services.js`, `src/main/app/ipc.js` | Merakit `LogReport`; IPC `report-sources`, `report-pick-folder`, `report-query` |
| `main.js` | Import `dialog`; fungsi `pickFolder` (dialog pilih folder milik jendela utama) diteruskan ke `createServices` |
| `preload.js` | `getReportSources`, `pickReportFolder`, `queryReport` |
| `src/renderer/ReportView.js` (baru) | Kelas `ReportView`: form filter, tabel, ringkasan, cetak, ekspor CSV |
| `src/renderer/app.js` | Perpindahan tab Download/Laporan, merakit `ReportView` |
| `src/renderer/status.css` | CSS tab, form laporan, dan `@media print` |
| `status.html` | Tombol tab Download/Laporan, view `#reportView`, `<script src="src/renderer/ReportView.js">` |
| `config.ini` | Bagian `[LAPORAN]` berisi Indikasi / Kontrol / Alarm → `D:\CRA_LOG\IND_BITS`, `CTL_BITS`, `ALL_ALARMS` |
| `package.json` | Versi `1.2.0`; `extraFiles` ditambah dua file `log_change_to_*.txt` |
| `changelog.json` | Entri rilis 1.2.0 |
| `build/installer.nsh` | Backup daftar `log_change_to_*.txt` lama di `customInit`, lalu dikembalikan di `customInstall` |
| `test/main.test.js` | 5 test baru (total 37) |
| `log_change_to_0.txt`, `log_change_to_1.txt` | **Tidak ada di patch.** Salin dari `E:\PROJECT\REPORT\` (isinya identik, dicek dengan `cmp`) |

## Cara menerapkan ulang

Jalankan dari folder proyek `E:\PROJECT\2025 logger elixs\Electrolog`.

1. Ambil patch dari file ini lalu terapkan:

   ```powershell
   $md = [IO.File]::ReadAllText("$PWD\UPDATE-1.2.0.md"); [IO.File]::WriteAllText("$env:TEMP\v120.patch", [regex]::Match($md, '(?s)```diff\r?\n(.*?)```').Groups[1].Value); git -c core.autocrlf=false apply --verbose "$env:TEMP\v120.patch"
   ```

   - Jika kode sudah berubah setelah 1.1.5 dan `git apply` menolak, pakai `git -c core.autocrlf=false apply --reject "$env:TEMP\v120.patch"`.
   - Bagian yang bentrok akan ditulis ke file `*.rej` untuk digabung manual.

2. Salin daftar kejadian 1/0:

   ```powershell
   Copy-Item "E:\PROJECT\REPORT\log_change_to_0.txt","E:\PROJECT\REPORT\log_change_to_1.txt" .
   ```

3. Ubah tanggal rilis 1.2.0 di `changelog.json`, yang masih tertulis `2026-12-01`.
4. Jalankan `npm test`. Hasil yang diharapkan: `37/37 lulus`.
5. Jalankan `npm run dist`. Hasilnya `dist\ElectroLogIXS Setup 1.2.0.exe`.

## Catatan teknis

**Aturan parsing baris log** (sama dengan Report.exe):

- Format baris: `tgl,jam,nama,[x],desc,...,event`.
- Jika baris hanya 5 kolom, `#null` disisipkan di indeks 3.
- Event `log change to` atau `alarm o`:
  - Nilai = 1 jika berisi `to 1` atau `alarm on`, selain itu 0.
- Event lain:
  - Deskripsi menjadi `desc - event`.
  - Nilai = 1 jika event ada di `log_change_to_1.txt`, 0 jika ada di `_0`, selain itu -1.
- **ELIX VAR**: nama diambil dari kolom `[len-2]`, bukan kolom `[2]`.

**Melewati file**:

- File diurutkan menurut timestamp baris pertama. File i dianggap mencakup `[t0_i, t0_{i+1})`.
- Sebuah file dilewati jika file berikutnya sudah mulai sebelum `start - 1 jam`.
- Pembacaan berhenti begitu `t0 > end + 1 jam`.
- File yang baris pertamanya rusak selalu dibaca.
- `mtime` sengaja **tidak** dipakai: mtime berubah saat file disalin, dan pada data asli 348 dari 379 file ikut terbaca (144 detik).

**Sengaja tidak di-port dari Report.exe:**

- Mode MySQL (scanner/plc/MFM/kWh/genset), Diary MFM, grafik, dan auto-delete tabel `trd`. Semuanya untuk proyek PLTM dan tidak aktif di `setting.xml`.
- Argumen PcVue (`--pos/--size/--handle/--exit`).
- Penyimpanan `<Resettings>`, digantikan `[LAPORAN]` dan tombol Folder….

**Perbedaan dari Report.exe:**

- Filter Nama/Deskripsi tidak membedakan huruf besar/kecil.
- Filter Nilai berupa pilihan sederhana, bukan operator.
- ELIX VAR aktif secara default.
- Filter Deskripsi berlaku pada deskripsi akhir, yang sudah termasuk event.

**Belum diverifikasi:**

- Instal dan upgrade NSIS di PC sungguhan (perlu admin/UAC), termasuk apakah `[LAPORAN]` dan daftar `log_change_to_*.txt` tetap ada setelah upgrade.

**Catatan keamanan Report.exe lama:**

- `Report.exe.config` dan `setting.xml` berisi password root MySQL dalam teks biasa. Sebaiknya password tersebut diganti.

## Patch

Dibuat dengan `git diff` dari 1.1.5 (struktur modular) ke 1.2.0. Line ending CRLF, sama dengan file proyek hasil checkout git (`core.autocrlf=true`); path relatif ke root proyek.

```diff
diff --git a/build/installer.nsh b/build/installer.nsh
index 9fd6b31..3c9684b 100644
--- a/build/installer.nsh
+++ b/build/installer.nsh
@@ -7,6 +7,10 @@
   IfFileExists "$PROGRAMFILES64\ElectroLogIXS\config.ini" 0 done_cfg_backup
     CopyFiles /SILENT "$PROGRAMFILES64\ElectroLogIXS\config.ini" "$TEMP\electrolog_config_backup.ini"
   done_cfg_backup:
+  ; Daftar kejadian 1/0 untuk Laporan Log yang sudah disesuaikan Admin ikut dipertahankan saat upgrade
+  RMDir /r "$TEMP\electrolog_lists"
+  CreateDirectory "$TEMP\electrolog_lists"
+  CopyFiles /SILENT "$PROGRAMFILES64\ElectroLogIXS\log_change_to_*.txt" "$TEMP\electrolog_lists"
 !macroend
 
 !macro customInstall
@@ -24,6 +28,8 @@
     ExecWait '"$INSTDIR\ElectroLogIXS.exe" --no-sandbox --migrate-config "$TEMP\electrolog_config_backup.ini" "$INSTDIR\config.ini"'
     Delete "$TEMP\electrolog_config_backup.ini"
   no_cfg_restore:
+  CopyFiles /SILENT "$TEMP\electrolog_lists\log_change_to_*.txt" "$INSTDIR"
+  RMDir /r "$TEMP\electrolog_lists"
 
   ; Jalan otomatis setelah login Windows (folder Startup semua akun, karena instalasi perMachine), agar download
   ; per jam tidak berhenti setelah PC restart. Dibuat ulang tiap upgrade karena uninstaller versi lama menghapusnya.
diff --git a/changelog.json b/changelog.json
index e817b38..092866f 100644
--- a/changelog.json
+++ b/changelog.json
@@ -1,5 +1,17 @@
 {
   "releases": [
+    {
+      "version": "1.2.0",
+      "date": "2026-12-01",
+      "title": "Tab Laporan Log (Pengganti Report.exe)",
+      "changes": [
+        "Tab baru \"Laporan Log\": menampilkan log VDU (Indikasi, Kontrol, Alarm — file .wri/.dat) per rentang tanggal & jam, menggantikan aplikasi Report.exe lama tanpa perlu .NET 2.0 dan Crystal Reports.",
+        "Filter Nama, Deskripsi, Nilai (1 / 0 / -1), batas baris, dan mode ELIX VAR — sama seperti Report.exe.",
+        "Cetak / simpan PDF langsung dari aplikasi dan ekspor CSV yang langsung terbaca per kolom di Excel.",
+        "Cepat untuk folder log berukuran GB: file di luar rentang tanggal dilewati tanpa dibaca.",
+        "Sumber log diatur Admin di bagian [LAPORAN] config.ini; daftar kejadian 1/0 di log_change_to_1.txt & log_change_to_0.txt tetap dipertahankan saat upgrade."
+      ]
+    },
     {
       "version": "1.1.5",
       "date": "2026-12-03",
diff --git a/config.ini b/config.ini
index cb02458..c0a52ff 100644
--- a/config.ini
+++ b/config.ini
@@ -31,3 +31,14 @@ ip2 = 172.26.4.8
 ; name = ELIXS-3
 ; ip1 = 172.25.4.11
 ; ip2 = 172.26.4.11
+
+; ---------------------------------------------------------------------
+; [LAPORAN] : Sumber log VDU untuk tab "Laporan Log" (pengganti Report.exe).
+;             Satu baris per sumber, format  Label = folder atau file log (.wri/.dat)
+;             Nilai 1/0 kejadian diatur di log_change_to_1.txt & log_change_to_0.txt
+;             (satu folder dengan config.ini).
+; ---------------------------------------------------------------------
+[LAPORAN]
+Indikasi = D:\CRA_LOG\IND_BITS
+Kontrol = D:\CRA_LOG\CTL_BITS
+Alarm = D:\CRA_LOG\ALL_ALARMS
diff --git a/main.js b/main.js
index d2c17e6..c816758 100644
--- a/main.js
+++ b/main.js
@@ -1,6 +1,6 @@
 // Titik masuk Electron (composition root): merakit layanan dari src/main, mendaftarkan IPC, dan membuat jendela.
 // Logika aplikasi ada di src/main/** — file ini hanya menyambungkan Electron dengan layanan tersebut.
-const { app, BrowserWindow, ipcMain, Notification, nativeTheme } = require("electron");
+const { app, BrowserWindow, ipcMain, Notification, nativeTheme, dialog } = require("electron");
 const path = require("path");
 const os = require("os");
 const { smartMigrateConfigIni } = require("./src/main/config/ini");
@@ -31,7 +31,13 @@ function notify(title, body) {
   }
 }
 
-registerIpc(ipcMain, createServices({ app, appRoot: __dirname, notify }));
+// Dialog pilih folder, modal terhadap jendela utama
+async function pickFolder(title) {
+  const r = await dialog.showOpenDialog(mainWindow, { title, properties: ["openDirectory"] });
+  return r.canceled ? null : r.filePaths[0];
+}
+
+registerIpc(ipcMain, createServices({ app, appRoot: __dirname, notify, pickFolder }));
 
 // === BUAT JENDELA ===
 // Mica (Windows 11 22H2+, build 22621): latar jendela mengambil warna wallpaper. Di Windows 10 diabaikan -> latar solid.
diff --git a/package.json b/package.json
index a28c58b..e2f6de5 100644
--- a/package.json
+++ b/package.json
@@ -1,6 +1,6 @@
 {
   "name": "electrolog-app",
-  "version": "1.1.5",
+  "version": "1.2.0",
   "description": "Aplikasi desktop ElectroLogIXS XP4",
   "author": "ElectroLogIXS",
   "main": "main.js",
@@ -26,6 +26,14 @@
       {
         "from": "config.ini",
         "to": "config.ini"
+      },
+      {
+        "from": "log_change_to_0.txt",
+        "to": "log_change_to_0.txt"
+      },
+      {
+        "from": "log_change_to_1.txt",
+        "to": "log_change_to_1.txt"
       }
     ],
     "win": {
diff --git a/preload.js b/preload.js
index 047306d..5d6488d 100644
--- a/preload.js
+++ b/preload.js
@@ -5,6 +5,9 @@ contextBridge.exposeInMainWorld("api", {
   acknowledgeUpdate: () => ipcRenderer.invoke("acknowledge-update"),
   getIpConfig: () => ipcRenderer.invoke("get-ip-config"),
   startDownload: () => ipcRenderer.invoke("start-download"),
+  getReportSources: () => ipcRenderer.invoke("report-sources"),
+  pickReportFolder: () => ipcRenderer.invoke("report-pick-folder"),
+  queryReport: (q) => ipcRenderer.invoke("report-query", q),
   onDownloadProgress: (callback) => {
     const listener = (_event, payload) => callback(payload);
     ipcRenderer.on("download-progress", listener);
diff --git a/src/main/app/ipc.js b/src/main/app/ipc.js
index fbe53c7..b759896 100644
--- a/src/main/app/ipc.js
+++ b/src/main/app/ipc.js
@@ -10,7 +10,7 @@ const AUTOSTART_DELAY_MS = 5 * 60 * 1000;
  * @param {Electron.IpcMain} ipcMain
  * @param {ReturnType<import("./services").createServices>} services
  */
-function registerIpc(ipcMain, { argv, configStore, access, retention, downloads, version }) {
+function registerIpc(ipcMain, { argv, configStore, access, retention, downloads, version, report, pickFolder }) {
   // Informasi versi & konfirmasi notifikasi update offline
   ipcMain.handle("get-version-info", async () => version.info(true));
   ipcMain.handle("acknowledge-update", async () => {
@@ -45,6 +45,17 @@ function registerIpc(ipcMain, { argv, configStore, access, retention, downloads,
       }
     })
   );
+
+  // Tab Laporan Log (pengganti Report.exe)
+  ipcMain.handle("report-sources", () => report.sources());
+  ipcMain.handle("report-pick-folder", () => pickFolder("Pilih folder log (.wri / .dat)"));
+  ipcMain.handle("report-query", async (_event, q) => {
+    try {
+      return await report.query(q);
+    } catch (err) {
+      return { error: err.code === "ENOENT" ? `Folder/file log tidak ditemukan: ${q.source}` : err.message };
+    }
+  });
 }
 
 module.exports = { registerIpc };
diff --git a/src/main/app/services.js b/src/main/app/services.js
index 602a53f..63ff542 100644
--- a/src/main/app/services.js
+++ b/src/main/app/services.js
@@ -7,6 +7,7 @@ const { DownloadHistory } = require("../storage/DownloadHistory");
 const { UnitDownloader } = require("../download/UnitDownloader");
 const { DownloadService } = require("../download/DownloadService");
 const { VersionService } = require("./VersionService");
+const { LogReport } = require("../report/LogReport");
 
 /**
  * Merakit seluruh layanan main process. main.js memanggilnya dengan Electron asli;
@@ -19,9 +20,10 @@ const { VersionService } = require("./VersionService");
  *   argv?: string[],
  *   env?: NodeJS.ProcessEnv,
  *   network?: Network,
+ *   pickFolder?: (title: string) => Promise<string | null>,
  * }} deps
  */
-function createServices({ app, appRoot, notify, argv = process.argv, env = process.env, network = new Network() }) {
+function createServices({ app, appRoot, notify, argv = process.argv, env = process.env, network = new Network(), pickFolder = async () => null }) {
   const logsRoot = () => path.join(app.getPath("desktop"), "Logs");
   const configStore = new ConfigStore({ app, env });
   const access = new AccessResolver({ configStore, network });
@@ -34,7 +36,8 @@ function createServices({ app, appRoot, notify, argv = process.argv, env = proce
     notify,
   });
   const version = new VersionService({ app, appRoot, notify });
-  return { argv, configStore, access, retention, downloads, version };
+  const report = new LogReport({ configStore });
+  return { argv, configStore, access, retention, downloads, version, report, pickFolder };
 }
 
 module.exports = { createServices };
diff --git a/src/main/config/ini.js b/src/main/config/ini.js
index bb88424..9d326c2 100644
--- a/src/main/config/ini.js
+++ b/src/main/config/ini.js
@@ -14,6 +14,7 @@ function readRawIni(content) {
       2: { name: null, ip1: null, ip2: null },
       3: { name: null, ip1: null, ip2: null },
     },
+    laporan: [], // [LAPORAN] Label = folder/file log VDU untuk tab "Laporan Log"
   };
 
   if (!content || typeof content !== "string") return data;
@@ -29,6 +30,13 @@ function readRawIni(content) {
       continue;
     }
 
+    // Label boleh berspasi dan path boleh berisi ';' — karena itu diurai sebelum kvMatch
+    if (currentSection === "LAPORAN") {
+      const m = line.match(/^([^=]+?)\s*=\s*(.+)$/);
+      if (m) data.laporan.push({ label: m[1].trim(), path: m[2].trim().replace(/^['"]|['"]$/g, "") });
+      continue;
+    }
+
     const kvMatch = line.match(/^([a-zA-Z0-9_.-]+)\s*[:=]\s*(.*)$/);
     if (!kvMatch) continue;
 
@@ -67,7 +75,8 @@ function buildSmartMergedConfigIni(newTemplateContent, oldContent) {
     oldData.units[2].ip1 ||
     oldData.units[2].ip2 ||
     oldData.units[3].ip1 ||
-    oldData.units[3].ip2;
+    oldData.units[3].ip2 ||
+    oldData.laporan.length > 0;
 
   if (!hasAnyOldValue) {
     return newTemplateContent;
@@ -79,8 +88,15 @@ function buildSmartMergedConfigIni(newTemplateContent, oldContent) {
     const secMatch = trimmed.match(/^\[([^\]]+)\]$/);
     if (secMatch) {
       currentSection = secMatch[1].trim().toUpperCase().replace(/[\s_-]+/g, "");
+      // Sumber laporan milik Admin menggantikan contoh bawaan template
+      if (currentSection === "LAPORAN" && oldData.laporan.length > 0) {
+        return [rawLine, ...oldData.laporan.map((l) => `${l.label} = ${l.path}`)].join("\r\n");
+      }
       return rawLine;
     }
+    if (currentSection === "LAPORAN") {
+      return oldData.laporan.length > 0 && trimmed && !trimmed.startsWith(";") ? null : rawLine;
+    }
 
     // Cocokkan baris aktif maupun baris template yang dikomentari (contoh: "; ip1 = 172.25.4.9")
     const propMatch = rawLine.match(/^(\s*)(;\s*)?([a-zA-Z0-9_]+)(\s*=\s*)(.*)$/);
@@ -135,7 +151,7 @@ function buildSmartMergedConfigIni(newTemplateContent, oldContent) {
     return rawLine;
   });
 
-  return mergedLines.join("\r\n");
+  return mergedLines.filter((l) => l !== null).join("\r\n");
 }
 
 // Dipanggil installer NSIS (--migrate-config): config.ini lama Admin -> template versi baru
diff --git a/src/main/report/LogReport.js b/src/main/report/LogReport.js
new file mode 100644
index 0000000..e9c4469
--- /dev/null
+++ b/src/main/report/LogReport.js
@@ -0,0 +1,121 @@
+// === LAPORAN LOG: pengganti Report.exe (ElsicomReport, mode teks / setting.xml mode="0") ===
+// Baris log VDU/PcVue: tgl,jam,nama,[x],deskripsi,...,kejadian. Contoh:
+//   11/06/2026,06:35:23,AWN,POINT,IXL_318.AWN.P.W15.LOCK,W15,Log change to 0
+// Jam boleh HH:mm:ss atau HH:mm:ss:fff (time_format lama).
+const fs = require("fs");
+const path = require("path");
+const { readRawIni } = require("../config/ini");
+
+const LOG_TS = /^(\d{1,2})\/(\d{1,2})\/(\d{4}),(\d{1,2}):(\d{2}):(\d{2})(?:[:.](\d{1,3}))?,/;
+const LOG_FILE_EXT = /\.(wri|dat)$/i;
+// ponytail: toleransi baris yang tidak urut waktu di batas antar file saat melewati file di luar rentang
+const LOG_SKIP_SLACK_MS = 60 * 60 * 1000;
+
+function parseLogTime(line) {
+  const m = LOG_TS.exec(line);
+  return m ? new Date(+m[3], m[2] - 1, +m[1], +m[4], +m[5], +m[6], +(m[7] || 0)).getTime() : NaN;
+}
+
+// Nilai sama persis dengan Report.exe: "Log change to 1"/"Alarm on" = 1, "...to 0"/"Alarm off" = 0,
+// kejadian lain dicari di log_change_to_1.txt / log_change_to_0.txt, tidak ketemu = -1
+function parseLogLine(line, elixVar, c0, c1) {
+  const t = parseLogTime(line);
+  if (Number.isNaN(t)) return null;
+  const f = line.split(",");
+  if (f.length === 5) f.splice(3, 0, "#null");
+  if (f.length < 6) return null;
+  const event = f[f.length - 1].trim();
+  const ev = event.toLowerCase();
+  let desc = f[4].trim();
+  let value;
+  if (ev.includes("alarm o") || ev.includes("log change to")) {
+    value = event.includes("to 1") || ev.includes("alarm on") ? 1 : 0;
+  } else {
+    desc += ` - ${event}`;
+    value = c1.has(event) ? 1 : c0.has(event) ? 0 : -1;
+  }
+  // "ELIX VAR": nama elemen diambil dari kolom ke-2 dari akhir (mis. W15), bukan kolom ke-3 (stasiun)
+  return { t, name: (elixVar ? f[f.length - 2] : f[2]).trim(), desc, value };
+}
+
+function readFirstBytes(file, n = 64) {
+  const fd = fs.openSync(file, "r");
+  try {
+    const buf = Buffer.alloc(n);
+    return buf.toString("latin1", 0, fs.readSync(fd, buf, 0, n, 0));
+  } finally {
+    fs.closeSync(fd);
+  }
+}
+
+/**
+ * Laporan log VDU (Indikasi / Kontrol / Alarm) per rentang waktu. Sumber diatur di [LAPORAN] config.ini,
+ * daftar kejadian 1/0 di log_change_to_1.txt / log_change_to_0.txt (satu folder dengan config.ini).
+ */
+class LogReport {
+  #configStore;
+
+  /** @param {{ configStore: import("../config/ConfigStore").ConfigStore }} deps */
+  constructor({ configStore }) {
+    this.#configStore = configStore;
+  }
+
+  /** @returns {{ label: string, path: string }[]} */
+  sources() {
+    return readRawIni(this.#configStore.read().content).laporan;
+  }
+
+  #changeList(fileName) {
+    try {
+      const text = fs.readFileSync(path.join(path.dirname(this.#configStore.path), fileName), "utf8");
+      return new Set(text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
+    } catch (_) {
+      return new Set();
+    }
+  }
+
+  /**
+   * @param {{ source: string, start: number, end: number, name?: string, desc?: string,
+   *           value?: ""|"1"|"0"|"-1", limit?: number, elixVar?: boolean }} q start/end = ms epoch
+   * @returns {Promise<{ rows: [number, string, string, number][], total: number, files: number, scanned: number }>}
+   */
+  async query(q) {
+    const files = fs.statSync(q.source).isFile()
+      ? [q.source]
+      : fs.readdirSync(q.source).filter((n) => LOG_FILE_EXT.test(n)).sort().map((n) => path.join(q.source, n));
+    const c0 = this.#changeList("log_change_to_0.txt");
+    const c1 = this.#changeList("log_change_to_1.txt");
+    const name = String(q.name || "").toLowerCase();
+    const desc = String(q.desc || "").toLowerCase();
+    const value = q.value === "" || q.value == null ? null : Number(q.value);
+    const limit = q.limit > 0 ? q.limit : Infinity;
+    const rows = [];
+    let total = 0;
+    let scanned = 0;
+
+    // Folder CTRL_LOG/ALL_ALARMS bisa berukuran GB: file di luar rentang tidak dibaca sama sekali.
+    // Urutkan menurut waktu baris pertama -> file i berisi [awal_i, awal_i+1). Sengaja tidak memakai
+    // mtime (berubah saat log disalin) maupun nama file (penomoran h000NNNN bisa berputar).
+    const heads = files
+      .map((file) => ({ file, t0: parseLogTime(readFirstBytes(file)) }))
+      .sort((a, b) => (a.t0 || 0) - (b.t0 || 0)); // baris pertama rusak (NaN) di depan & selalu dibaca
+
+    for (let i = 0; i < heads.length; i++) {
+      const { file, t0 } = heads[i];
+      if (t0 > q.end + LOG_SKIP_SLACK_MS) break;
+      if (!Number.isNaN(t0) && heads[i + 1] && heads[i + 1].t0 < q.start - LOG_SKIP_SLACK_MS) continue;
+      scanned++;
+      for (const line of (await fs.promises.readFile(file, "latin1")).split(/\r?\n/)) {
+        const r = parseLogLine(line, q.elixVar, c0, c1);
+        if (!r || r.t < q.start || r.t > q.end) continue;
+        if (name && !r.name.toLowerCase().includes(name)) continue;
+        if (desc && !r.desc.toLowerCase().includes(desc)) continue;
+        if (value !== null && r.value !== value) continue;
+        if (++total <= limit) rows.push([r.t, r.name, r.desc, r.value]);
+      }
+    }
+    return { rows, total, files: files.length, scanned };
+  }
+}
+
+module.exports = { LogReport, parseLogTime, parseLogLine };
diff --git a/src/renderer/ReportView.js b/src/renderer/ReportView.js
new file mode 100644
index 0000000..463339a
--- /dev/null
+++ b/src/renderer/ReportView.js
@@ -0,0 +1,122 @@
+// ===== Tab Laporan Log (pengganti Report.exe) =====
+const pad2 = (n) => String(n).padStart(2, "0");
+const toLocalInput = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${clock(d)}`;
+
+function fmtTs(ms) {
+  const d = new Date(ms);
+  const frac = d.getMilliseconds() ? `.${String(d.getMilliseconds()).padStart(3, "0")}` : "";
+  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()} ${clock(d)}${frac}`;
+}
+
+const valueTag = (v) => (v === 1 ? '<span class="tag ok">1</span>' : v === 0 ? '<span class="tag">0</span>' : '<span class="sub">-1</span>');
+
+/** Form filter, tabel hasil, cetak dan ekspor CSV laporan log VDU */
+class ReportView {
+  #bridge;
+  #sources = [];
+  #result = null;
+
+  constructor(bridge) {
+    this.#bridge = bridge;
+  }
+
+  bind() {
+    $("rpForm").addEventListener("submit", (e) => this.run(e));
+    $("rpPick").addEventListener("click", () => this.pickFolder());
+    $("rpPrint").addEventListener("click", () => window.print());
+    $("rpCsv").addEventListener("click", () => this.exportCsv());
+  }
+
+  async init() {
+    try {
+      this.#sources = await this.#bridge.getReportSources();
+    } catch (_) {}
+    this.#renderSources();
+    const today = new Date();
+    today.setHours(0, 0, 0, 0);
+    $("rpStart").value = toLocalInput(today);
+    $("rpEnd").value = toLocalInput(new Date(today.getTime() + 86399000));
+  }
+
+  #renderSources(selected) {
+    $("rpSource").innerHTML = this.#sources.length
+      ? this.#sources.map((s) => `<option value="${escapeHtml(s.path)}">${escapeHtml(s.label)} — ${escapeHtml(s.path)}</option>`).join("")
+      : `<option value="">Belum ada sumber di [LAPORAN] config.ini — klik "Folder…"</option>`;
+    if (selected) $("rpSource").value = selected;
+  }
+
+  #message(text, isError = false) {
+    this.#result = null;
+    $("rpPrint").disabled = $("rpCsv").disabled = true;
+    $("rpSummary").textContent = "";
+    $("rpBody").innerHTML = `<tr><td colspan="5" class="empty ${isError ? "rp-error" : ""}">${escapeHtml(text)}</td></tr>`;
+  }
+
+  async pickFolder() {
+    const dir = await this.#bridge.pickReportFolder();
+    if (!dir) return;
+    if (!this.#sources.some((s) => s.path === dir)) this.#sources.push({ label: dir.split("\\").pop() || dir, path: dir });
+    this.#renderSources(dir);
+  }
+
+  async run(e) {
+    e.preventDefault();
+    const source = $("rpSource").value;
+    const start = new Date($("rpStart").value).getTime();
+    const end = new Date($("rpEnd").value).getTime() + 999; // "23:59:59" ikut mencakup 23:59:59:500
+    if (!source) return this.#message("Pilih sumber log terlebih dahulu.", true);
+    if (!(start <= end)) return this.#message("Waktu mulai harus sebelum waktu selesai.", true);
+
+    $("rpShow").disabled = true;
+    $("rpShow").textContent = "Memuat…";
+    try {
+      const r = await this.#bridge.queryReport({
+        source,
+        start,
+        end,
+        name: $("rpName").value.trim(),
+        desc: $("rpDesc").value.trim(),
+        value: $("rpValue").value,
+        limit: Number($("rpLimit").value) || 0,
+        elixVar: $("rpElixVar").checked,
+      });
+      if (r.error) return this.#message(r.error, true);
+
+      const label = (this.#sources.find((s) => s.path === source) || {}).label || source;
+      this.#result = { ...r, label, start };
+      const shown = r.rows.length < r.total ? ` · ditampilkan ${r.rows.length.toLocaleString("id-ID")} pertama (naikkan batas baris / persempit filter)` : "";
+      $("rpSummary").innerHTML =
+        `<span><b>${escapeHtml(label)}</b> · ${fmtTs(start)} s.d. ${fmtTs(end - 999)}</span>` +
+        `<span>${r.total.toLocaleString("id-ID")} baris cocok${shown} · ${r.scanned} dari ${r.files} file dibaca</span>`;
+      $("rpBody").innerHTML = r.rows.length
+        ? r.rows
+            .map(
+              (row, i) =>
+                `<tr><td class="num">${i + 1}</td><td class="nowrap mono">${fmtTs(row[0])}</td>` +
+                `<td class="nowrap">${escapeHtml(row[1])}</td><td>${escapeHtml(row[2])}</td><td class="num">${valueTag(row[3])}</td></tr>`
+            )
+            .join("")
+        : `<tr><td colspan="5" class="empty">Tidak ada baris log yang cocok dengan filter.</td></tr>`;
+      $("rpPrint").disabled = $("rpCsv").disabled = r.rows.length === 0;
+    } catch (err) {
+      this.#message(err.message || String(err), true);
+    } finally {
+      $("rpShow").disabled = false;
+      $("rpShow").textContent = "Tampilkan";
+    }
+  }
+
+  // "sep=;" + ASCII: dibuka Excel locale Indonesia maupun US langsung per kolom (sama seperti riwayat download)
+  exportCsv() {
+    const { rows, label, start } = this.#result;
+    const cell = (v) => String(v).replace(/[;\r\n]+/g, ",");
+    const csv =
+      "sep=;\r\nNo;Waktu;Nama;Deskripsi;Nilai\r\n" +
+      rows.map((r, i) => [i + 1, fmtTs(r[0]), r[1], r[2], r[3]].map(cell).join(";")).join("\r\n") +
+      "\r\n";
+    const a = document.createElement("a");
+    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
+    a.download = `Laporan-${label.replace(/[\\/:*?"<>|\s]+/g, "_")}-${toLocalInput(new Date(start)).slice(0, 10)}.csv`;
+    a.click();
+  }
+}
diff --git a/src/renderer/app.js b/src/renderer/app.js
index 33324e2..5f7dd55 100644
--- a/src/renderer/app.js
+++ b/src/renderer/app.js
@@ -12,8 +12,20 @@
   });
   const version = new VersionView(bridge);
   const editor = new ConfigEditor(bridge, () => downloads.configChanged());
+  const report = new ReportView(bridge);
+
+  // Tab Download Log / Laporan Log
+  function showView(view) {
+    document.querySelectorAll(".tab-group button").forEach((b) => (b.className = b.dataset.view === view ? "tab" : "tab-btn"));
+    document.querySelector(".layout").hidden = view !== "download";
+    $("reportView").hidden = view !== "report";
+  }
 
   function init() {
+    document.querySelectorAll(".tab-group button").forEach((b) => b.addEventListener("click", () => showView(b.dataset.view)));
+    report.bind();
+    report.init();
+
     downloads.bind();
     version.bind();
     editor.bind();
diff --git a/src/renderer/status.css b/src/renderer/status.css
index 30579d4..905ac15 100644
--- a/src/renderer/status.css
+++ b/src/renderer/status.css
@@ -451,3 +451,53 @@ table.grid { width: 100%; border-collapse: collapse; background: var(--panel); }
 .release-ver { font-weight: 700; }
 
 .release-date { font-size: 12px; color: var(--muted); }
+
+/* ===== Tab Laporan Log (pengganti Report.exe) ===== */
+[hidden] { display: none !important; }
+.tab-group { display: flex; gap: 6px; }
+.tab-group button { padding: 4px 18px; font: 600 13px "Segoe UI", system-ui, sans-serif; cursor: pointer; }
+.rp-actions { display: flex; gap: 8px; }
+
+.rp-filter {
+  display: grid;
+  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
+  gap: 8px 12px;
+  align-items: end;
+  margin-bottom: 10px;
+  padding: 10px 12px;
+  background: var(--panel);
+  border: 1px solid var(--border);
+  border-radius: 12px;
+}
+.rp-filter label { display: flex; flex-direction: column; gap: 3px; font-size: 11px; color: var(--muted); }
+.rp-filter label.rp-source { grid-column: 1 / -1; }
+.rp-filter label.rp-check { flex-direction: row; align-items: center; gap: 6px; padding-bottom: 6px; font-size: 12px; color: var(--text); }
+.rp-filter input:not([type="checkbox"]), .rp-filter select {
+  min-width: 0;
+  padding: 4px 8px;
+  font: 12.5px "Segoe UI", system-ui, sans-serif;
+  color: var(--text);
+  background: var(--panel-2);
+  border: 1px solid var(--border);
+  border-radius: 6px;
+  color-scheme: dark;
+}
+.rp-row { display: flex; gap: 6px; }
+.rp-row select { flex: 1; }
+.grid td.nowrap { white-space: nowrap; }
+.rp-error { color: var(--fail); }
+
+@media print {
+  @page { margin: 12mm; }
+  html.material body, body { background: #fff; color: #000; }
+  .chrome, .layout, .statusbar, .rp-filter, .rp-actions, .notice, .modal-backdrop { display: none !important; }
+  #reportView { padding: 0; }
+  #reportView h1 { color: #000; }
+  .info-row, .sub { color: #333; }
+  .table-wrap { overflow: visible; border: none; border-radius: 0; }
+  table.grid { background: #fff; font-size: 10.5px; }
+  .grid th { color: #000; background: #e8e8e8; }
+  .grid td { border-top: 1px solid #ccc; }
+  .tag { color: #000 !important; border-color: #888 !important; }
+  .grid tr { break-inside: avoid; }
+}
diff --git a/status.html b/status.html
index 8bdb8ff..f7629aa 100644
--- a/status.html
+++ b/status.html
@@ -21,7 +21,10 @@
     </header>
 
     <nav class="tabs">
-      <span class="tab">Download Log</span>
+      <div class="tab-group">
+        <button class="tab" type="button" data-view="download">Download Log</button>
+        <button class="tab-btn" type="button" data-view="report">Laporan Log</button>
+      </div>
       <button id="versionBadgeBtn" class="tab-btn" type="button" title="Riwayat versi &amp; pembaruan">v…</button>
     </nav>
   </div>
@@ -92,6 +95,54 @@
     </main>
   </div>
 
+  <main id="reportView" hidden>
+    <div class="title-row">
+      <h1>Laporan Log</h1>
+      <div class="rp-actions">
+        <button id="rpPrint" class="btn" type="button" disabled>Cetak / PDF</button>
+        <button id="rpCsv" class="btn" type="button" disabled>Ekspor CSV</button>
+      </div>
+    </div>
+
+    <form id="rpForm" class="rp-filter">
+      <label class="rp-source">Sumber log
+        <span class="rp-row">
+          <select id="rpSource"></select>
+          <button id="rpPick" class="btn" type="button">Folder…</button>
+        </span>
+      </label>
+      <label>Mulai <input id="rpStart" type="datetime-local" step="1" required></label>
+      <label>Selesai <input id="rpEnd" type="datetime-local" step="1" required></label>
+      <label>Nama <input id="rpName" type="text" placeholder="semua"></label>
+      <label>Deskripsi <input id="rpDesc" type="text" placeholder="semua"></label>
+      <label>Nilai
+        <select id="rpValue">
+          <option value="">Semua</option>
+          <option value="1">1 — Menyala / ON</option>
+          <option value="0">0 — Padam / OFF</option>
+          <option value="-1">-1 — Tidak dikenal</option>
+        </select>
+      </label>
+      <label>Batas baris <input id="rpLimit" type="number" min="1" value="5000" placeholder="semua"></label>
+      <label class="rp-check" title="Nama elemen diambil dari kolom ke-2 dari akhir (mis. W15), bukan kode stasiun">
+        <input id="rpElixVar" type="checkbox" checked> ELIX VAR
+      </label>
+      <button id="rpShow" class="btn primary" type="submit">Tampilkan</button>
+    </form>
+
+    <div id="rpSummary" class="info-row"></div>
+    <div class="table-wrap">
+      <table class="grid">
+        <thead>
+          <tr><th class="num">No</th><th>Waktu</th><th>Nama</th><th>Deskripsi</th><th class="num">Nilai</th></tr>
+        </thead>
+        <tbody id="rpBody">
+          <tr><td colspan="5" class="empty">Pilih sumber log &amp; rentang waktu, lalu klik Tampilkan.</td></tr>
+        </tbody>
+      </table>
+    </div>
+  </main>
+
   <footer class="statusbar">
     <span id="retentionText">Retensi log lokal: 90 hari</span>
     <span>Riwayat download: C:\ProgramData\ElectroLogIXS\riwayat</span>
@@ -126,6 +177,7 @@
   <script src="src/renderer/views.js"></script>
   <script src="src/renderer/ConfigEditor.js"></script>
   <script src="src/renderer/DownloadController.js"></script>
+  <script src="src/renderer/ReportView.js"></script>
   <script src="src/renderer/app.js"></script>
 </body>
 </html>
diff --git a/test/main.test.js b/test/main.test.js
index 19d098a..dac92be 100644
--- a/test/main.test.js
+++ b/test/main.test.js
@@ -10,7 +10,8 @@ const os = require("os");
 const { createServices } = require("../src/main/app/services");
 const { registerIpc } = require("../src/main/app/ipc");
 const { Network } = require("../src/main/network/Network");
-const { parseMultiConfigIni, buildSmartMergedConfigIni } = require("../src/main/config/ini");
+const { readRawIni, parseMultiConfigIni, buildSmartMergedConfigIni } = require("../src/main/config/ini");
+const { parseLogLine } = require("../src/main/report/LogReport");
 const { isSameStationSubnet } = require("../src/main/network/ipv4");
 const { getLocalDateInfo } = require("../src/main/storage/dates");
 const { copyFileAsAdmin, COPY_AS_ADMIN_SCRIPT } = require("../src/main/config/ConfigStore");
@@ -153,6 +154,69 @@ const lastHistoryRow = () => fs.readFileSync(historyFile(), "utf8").trim().split
     assert(r.valid && r.units.length === 2 && r.units[1].name === "B" && r.units[0].endpoints.length === 1, JSON.stringify(r));
   });
 
+  // ===== Laporan Log (pengganti Report.exe) =====
+  await test("config.ini bawaan: [LAPORAN] berisi 3 sumber VDU", () => {
+    const l = readRawIni(template).laporan;
+    assert(l.length === 3 && l[0].label === "Indikasi" && l[0].path === "D:\\CRA_LOG\\IND_BITS", JSON.stringify(l));
+  });
+  await test("migrasi: sumber [LAPORAN] milik Admin dipertahankan (label berspasi, path berisi ';')", () => {
+    const old = "[PC]\nip1=172.25.9.10\n[ELIXS1]\nip1=172.25.9.8\n[LAPORAN]\nAlarm Stasiun = E:\\LOG;A\\ALARM\n";
+    const merged = buildSmartMergedConfigIni(template, old);
+    const l = readRawIni(merged).laporan;
+    assert(l.length === 1 && l[0].label === "Alarm Stasiun" && l[0].path === "E:\\LOG;A\\ALARM", JSON.stringify(l));
+    assert(parseMultiConfigIni(merged).valid, "config hasil migrasi tidak valid");
+  });
+
+  const c0 = new Set(["Indikasi Trek Kosong"]);
+  const c1 = new Set(["Indikasi Trek Terisi"]);
+  await test("baris log ELIXS 7 kolom: 'Log change to 0', nama biasa vs ELIX VAR", () => {
+    const line = "11/06/2026,06:35:23,AWN,POINT,IXL_318.AWN.P.W15.LOCK,W15,Log change to 0";
+    const a = parseLogLine(line, false, c0, c1);
+    const b = parseLogLine(line, true, c0, c1);
+    assert(a.name === "AWN" && b.name === "W15" && a.desc === "IXL_318.AWN.P.W15.LOCK" && a.value === 0, JSON.stringify([a, b]));
+    assert(a.t === new Date(2026, 5, 11, 6, 35, 23).getTime(), "waktu salah");
+  });
+  await test("baris log: daftar log_change_to_1/0, Alarm on/off, -1, 5 kolom + milidetik, baris rusak", () => {
+    const on = parseLogLine("01/12/2026,08:00:00:250,T12,Trek 12,Indikasi Trek Terisi", false, c0, c1);
+    assert(on.value === 1 && on.name === "T12" && on.desc === "Trek 12 - Indikasi Trek Terisi" && on.t % 1000 === 250, JSON.stringify(on));
+    const unk = parseLogLine("01/12/2026,08:00:01,BDW,TRACK,IXL.T.15.CLEAR,15T,SIRKIT SEPUR ISI", true, c0, c1);
+    assert(unk.value === -1 && unk.desc === "IXL.T.15.CLEAR - SIRKIT SEPUR ISI" && unk.name === "15T", JSON.stringify(unk));
+    assert(parseLogLine("01/12/2026,08:00:02,G1,#,Genset,Alarm on", false, c0, c1).value === 1, "alarm on");
+    assert(parseLogLine("01/12/2026,08:00:03,G1,#,Genset,Alarm off", false, c0, c1).value === 0, "alarm off");
+    assert(parseLogLine("--- Page 1 ---", false, c0, c1) === null, "baris non-log diterima");
+    assert(parseLogLine("01/12/2026,08:00:01,a,b", false, c0, c1) === null, "baris 4 kolom diterima");
+  });
+  await test("laporan: filter waktu/nama/nilai/batas; file di luar rentang & bukan .wri/.dat tidak dibaca", async () => {
+    const dir = path.join(SCRATCH, "IND_BITS");
+    fs.mkdirSync(dir);
+    const L = (hms, name, ev) => `01/12/2026,${hms},STA,TRACK,IXL.T.${name},${name},${ev}`;
+    const put = (file, lines) => fs.writeFileSync(path.join(dir, file), lines.join("\r\n"));
+    // Nama file sengaja tidak urut waktu (penomoran berputar). Baris "sisipan" di dalam rentang membuktikan
+    // file yang seharusnya dilewati memang tidak dibaca.
+    // h0009: 05:00-06:30 (file berikutnya mulai 06:30 < 08:00 - 1 jam) -> dilewati
+    put("h0009.dat", [L("05:00:00", "11T", "Log change to 1"), L("08:10:00", "11T", "Log change to 1")]);
+    put("h0001.dat", [L("06:30:00", "11T", "Log change to 0"), L("07:59:59", "11T", "Log change to 1"),
+      L("08:00:00", "11T", "Log change to 1"), L("08:30:00", "12T", "Log change to 0"), "sampah", L("09:00:00", "11T", "Log change to 0")]);
+    // h0002: mulai 12:00 (> selesai + 1 jam) -> dilewati
+    put("h0002.wri", [L("12:00:00", "11T", "Log change to 1"), L("08:20:00", "11T", "Log change to 1")]);
+    // baris pertama rusak -> waktu awal tak diketahui, tetap dibaca agar tidak ada log yang hilang
+    put("h0005.dat", ["HEADER RUSAK", L("09:30:00", "13T", "Log change to 1")]);
+    put("catatan.txt", [L("08:15:00", "11T", "Log change to 1")]);
+
+    const q = { source: dir, start: new Date(2026, 11, 1, 8).getTime(), end: new Date(2026, 11, 1, 10).getTime(), elixVar: true };
+    const all = await services.report.query(q);
+    assert(all.total === 4 && all.files === 4 && all.scanned === 2, JSON.stringify(all));
+    assert(all.rows.map((r) => `${r[1]}=${r[3]}`).join() === "13T=1,11T=1,12T=0,11T=0", JSON.stringify(all.rows));
+    const f = await services.report.query({ ...q, name: "11t", value: "0" });
+    assert(f.total === 1 && f.rows[0][0] === new Date(2026, 11, 1, 9).getTime(), JSON.stringify(f));
+    const lim = await services.report.query({ ...q, limit: 2 });
+    assert(lim.rows.length === 2 && lim.total === 4, JSON.stringify(lim));
+    const one = await services.report.query({ ...q, source: path.join(dir, "h0001.dat"), desc: "ixl.t.12" });
+    assert(one.total === 1 && one.rows[0][1] === "12T", JSON.stringify(one));
+    const missing = await handlers["report-query"](null, { ...q, source: path.join(dir, "tidak-ada") });
+    assert(/tidak ditemukan/.test(missing.error), JSON.stringify(missing));
+  });
+
   // ===== Retensi & versi =====
   await test("retensi hapus > 90 hari, simpan 90 hari", () => {
     const logs = path.join(DIRS.desktop, "Logs");
```
