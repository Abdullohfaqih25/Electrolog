const { app, BrowserWindow, ipcMain, Notification, nativeTheme } = require("electron");
const path = require("path");
const axios = require("axios");
const fs = require("fs");
const crypto = require("crypto");
const os = require("os");
const httpModule = require("http");
const dgram = require("dgram");
const { execFile } = require("child_process");

const RETENTION_DAYS = 90;
const MAX_ELIXS_UNITS = 3;
const CONFIG_FILENAME = "config.ini";
const VERSION_STATE_FILENAME = "version-state.json";

// === Helper: Baca nilai mentah [PC] & [ELIXS1..3] dari config.ini (dipakai runtime & migrasi installer) ===
function readRawIni(content) {
  const data = {
    pc: { ip1: null, ip2: null },
    units: {
      1: { name: null, ip1: null, ip2: null },
      2: { name: null, ip1: null, ip2: null },
      3: { name: null, ip1: null, ip2: null },
    },
  };

  if (!content || typeof content !== "string") return data;

  let currentSection = "";
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith(";") || line.startsWith("#") || line.startsWith("//")) continue;

    const secMatch = line.match(/^\[([^\]]+)\]$/);
    if (secMatch) {
      currentSection = secMatch[1].trim().toUpperCase().replace(/[\s_-]+/g, "");
      continue;
    }

    const kvMatch = line.match(/^([a-zA-Z0-9_.-]+)\s*[:=]\s*(.*)$/);
    if (!kvMatch) continue;

    const key = kvMatch[1].trim().toLowerCase().replace(/[\s.-]+/g, "_");
    // Komentar inline hanya ';' agar nama seperti "Gardu #1" tidak terpotong
    const val = kvMatch[2].split(";")[0].trim();
    if (!val) continue;

    if (currentSection === "PC") {
      if (["ip1", "ip_1", "lan1", "primary", "pc_ip1", "pc_ip"].includes(key)) data.pc.ip1 = val;
      else if (["ip2", "ip_2", "lan2", "backup", "secondary", "pc_ip2"].includes(key)) data.pc.ip2 = val;
      continue;
    }

    const elixsSecMatch = currentSection.match(/^ELIXS([123])$/);
    if (elixsSecMatch) {
      const idx = Number(elixsSecMatch[1]);
      if (["name", "nama", "label"].includes(key)) data.units[idx].name = val;
      else if (["ip1", "ip_1", "lan1", "primary", "elixs_ip1", "ip"].includes(key)) data.units[idx].ip1 = val;
      else if (["ip2", "ip_2", "lan2", "backup", "secondary", "elixs_ip2"].includes(key)) data.units[idx].ip2 = val;
    }
  }

  return data;
}

// === Helper: Gabungkan nilai IP lama Admin ke dalam struktur template config.ini terbaru ===
function buildSmartMergedConfigIni(newTemplateContent, oldContent) {
  const oldData = readRawIni(oldContent);

  const hasAnyOldValue =
    oldData.pc.ip1 ||
    oldData.pc.ip2 ||
    oldData.units[1].ip1 ||
    oldData.units[1].ip2 ||
    oldData.units[2].ip1 ||
    oldData.units[2].ip2 ||
    oldData.units[3].ip1 ||
    oldData.units[3].ip2;

  if (!hasAnyOldValue) {
    return newTemplateContent;
  }

  let currentSection = "";
  const mergedLines = newTemplateContent.split(/\r?\n/).map((rawLine) => {
    const trimmed = rawLine.trim();
    const secMatch = trimmed.match(/^\[([^\]]+)\]$/);
    if (secMatch) {
      currentSection = secMatch[1].trim().toUpperCase().replace(/[\s_-]+/g, "");
      return rawLine;
    }

    // Cocokkan baris aktif maupun baris template yang dikomentari (contoh: "; ip1 = 172.25.4.9")
    const propMatch = rawLine.match(/^(\s*)(;\s*)?([a-zA-Z0-9_]+)(\s*=\s*)(.*)$/);
    if (!propMatch) return rawLine;

    const indent = propMatch[1] || "";
    const wasCommented = Boolean(propMatch[2]);
    const propKey = propMatch[3].toLowerCase();
    const eqSep = propMatch[4];
    const templateDefaultVal = propMatch[5];

    if (currentSection === "PC") {
      if (propKey === "ip1" && oldData.pc.ip1) {
        return `${indent}ip1${eqSep}${oldData.pc.ip1}`;
      }
      if (propKey === "ip2") {
        if (oldData.pc.ip2) return `${indent}ip2${eqSep}${oldData.pc.ip2}`;
        if (oldData.pc.ip1) return `${indent}; ip2${eqSep}${templateDefaultVal}`;
      }
      return rawLine;
    }

    const elixsMatch = currentSection.match(/^ELIXS([123])$/);
    if (elixsMatch) {
      const idx = Number(elixsMatch[1]);
      const oldUnit = oldData.units[idx];
      const unitWasConfigured = Boolean(oldUnit.ip1 || oldUnit.ip2);

      if (!unitWasConfigured) {
        // Jika unit ini (misal ELIXS2/ELIXS3) memang belum diaktifkan di config lama, pastikan tetap berupa komentar contoh
        if (idx > 1 && !wasCommented) {
          return `${indent}; ${propKey}${eqSep}${templateDefaultVal}`;
        }
        return rawLine;
      }

      // Unit pernah dikonfigurasi Admin -> aktifkan (hapus tanda ';') dan isi nilai milik Admin
      if (propKey === "name") {
        const finalName = oldUnit.name || templateDefaultVal.split(";")[0].trim() || `ELIXS-${idx}`;
        return `${indent}name${eqSep}${finalName}`;
      }
      if (propKey === "ip1") {
        if (oldUnit.ip1) return `${indent}ip1${eqSep}${oldUnit.ip1}`;
        return `${indent}; ip1${eqSep}${templateDefaultVal}`;
      }
      if (propKey === "ip2") {
        if (oldUnit.ip2) return `${indent}ip2${eqSep}${oldUnit.ip2}`;
        return `${indent}; ip2${eqSep}${templateDefaultVal}`;
      }
    }

    return rawLine;
  });

  return mergedLines.join("\r\n");
}

function smartMigrateConfigIni(oldConfigPath, targetConfigPath) {
  if (!oldConfigPath || !targetConfigPath) return;
  if (!fs.existsSync(oldConfigPath) || !fs.existsSync(targetConfigPath)) return;

  const oldContent = fs.readFileSync(oldConfigPath, "utf8");
  const newTemplateContent = fs.readFileSync(targetConfigPath, "utf8");
  const merged = buildSmartMergedConfigIni(newTemplateContent, oldContent);
  fs.writeFileSync(targetConfigPath, merged, "utf8");
}

// Mode CLI khusus installer NSIS: migrasi struktur config.ini lalu langsung keluar tanpa membuka GUI
const migrateFlagIndex = process.argv.indexOf("--migrate-config");
if (migrateFlagIndex !== -1) {
  const backupIniPath = process.argv[migrateFlagIndex + 1];
  const installedIniPath = process.argv[migrateFlagIndex + 2];
  try {
    smartMigrateConfigIni(backupIniPath, installedIniPath);
  } catch (err) {
    console.error("⚠️ Gagal menjalankan migrasi config.ini:", err.message);
  }
  process.exit(0);
}

let osToastShownInSession = false;

if (app && typeof app.setAppUserModelId === "function") {
  app.setAppUserModelId("com.electrolog.app");
}

// === Helper: Baca Versi Aktif, Changelog, & Status Update Offline ===
function loadChangelogReleases() {
  try {
    const changelogPath = path.join(__dirname, "changelog.json");
    if (fs.existsSync(changelogPath)) {
      const parsed = JSON.parse(fs.readFileSync(changelogPath, "utf8"));
      if (parsed && Array.isArray(parsed.releases)) {
        return parsed.releases;
      }
    }
  } catch (err) {
    console.warn("⚠️ Gagal membaca changelog.json:", err.message);
  }
  return [];
}

// === Helper: Notifikasi OS (Windows toast), tetap terlihat walau jendela diminimalkan ===
function notify(title, body) {
  try {
    if (Notification.isSupported()) new Notification({ title, body }).show();
  } catch (err) {
    console.warn("⚠️ Gagal menampilkan notifikasi sistem:", err.message);
  }
}

function getVersionStatePath() {
  return path.join(app.getPath("userData"), VERSION_STATE_FILENAME);
}

function readVersionState() {
  const statePath = getVersionStatePath();
  try {
    if (fs.existsSync(statePath)) {
      return JSON.parse(fs.readFileSync(statePath, "utf8"));
    }
  } catch (_) {}
  return null;
}

function getVersionAndUpdateInfo(triggerOsToast = true) {
  const currentVersion = app.getVersion();
  const releases = loadChangelogReleases();
  const currentRelease =
    releases.find((r) => r.version === currentVersion) || {
      version: currentVersion,
      date: getLocalDateInfo().folderName,
      title: `Pembaruan Aplikasi v${currentVersion}`,
      changes: [`Aplikasi telah diperbarui ke versi v${currentVersion}.`],
    };

  // Tanpa version-state.json = instalasi baru (belum ada versi lama yang pernah terpasang di lapangan)
  const savedState = readVersionState();
  const ackedVersion = savedState ? savedState.acknowledgedVersion : null;
  const showUpdateNotification = ackedVersion !== currentVersion;
  const previousVersion =
    ackedVersion && ackedVersion !== currentVersion ? ackedVersion : (savedState && savedState.previousVersion) || null;

  if (showUpdateNotification && triggerOsToast && !osToastShownInSession) {
    osToastShownInSession = true;
    notify(
      `⚡ ElectroLogIXS v${currentVersion}`,
      previousVersion
        ? `Aplikasi berhasil diperbarui dari v${previousVersion} ke v${currentVersion} (${currentRelease.title}).`
        : `ElectroLogIXS v${currentVersion} aktif (${currentRelease.title}).`
    );
  }

  return {
    currentVersion,
    previousVersion,
    showUpdateNotification,
    currentRelease,
    releases,
  };
}

function acknowledgeCurrentVersion() {
  const currentVersion = app.getVersion();
  const prevInfo = getVersionAndUpdateInfo(false);
  const userDataDir = app.getPath("userData");
  if (!fs.existsSync(userDataDir)) {
    fs.mkdirSync(userDataDir, { recursive: true });
  }

  const newState = {
    acknowledgedVersion: currentVersion,
    previousVersion: prevInfo.previousVersion,
    acknowledgedAt: new Date().toISOString(),
  };

  fs.writeFileSync(getVersionStatePath(), JSON.stringify(newState, null, 2), "utf8");
  return { success: true, currentVersion };
}

// === Helper: Validasi alamat IPv4 (dengan port opsional untuk target ELIXS) ===
function parseIpv4(raw, allowPort = false) {
  if (!raw || typeof raw !== "string") return null;
  const cleaned = raw
    .trim()
    .replace(/^['"]|['"]$/g, "")
    .replace(/^https?:\/\//i, "")
    .trim();
  if (!cleaned) return null;

  const pattern = allowPort
    ? /^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?$/
    : /^(\d{1,3}(?:\.\d{1,3}){3})$/;

  const match = cleaned.match(pattern);
  if (!match) return null;

  const ip = match[1];
  const port = match[2];
  const octets = ip.split(".").map(Number);
  if (octets.length !== 4 || octets.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return null;
  }

  if (port !== undefined) {
    const portNum = Number(port);
    if (Number.isNaN(portNum) || portNum < 1 || portNum > 65535) return null;
    return { ip, hostPort: `${ip}:${portNum}` };
  }

  return { ip, hostPort: ip };
}

function ipToUint32(ip) {
  const parts = ip.split(".").map(Number);
  return (((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0);
}

function sanitizeFolderName(name) {
  return String(name || "ELIXS")
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
    .replace(/\s+/g, "_");
}

// === Helper: Ambil seluruh IPv4 aktif pada kartu jaringan PC lokal (hanya untuk info & netmask) ===
function getLocalIpv4Interfaces() {
  let nets;
  try {
    nets = os.networkInterfaces();
  } catch (err) {
    // Windows GetAdaptersAddresses bisa gagal sesaat (mis. banyak adaptor / adaptor DHCP berganti status)
    console.warn("⚠️ Gagal membaca daftar kartu jaringan:", err.message);
    return [];
  }
  const results = [];

  for (const [ifaceName, addresses] of Object.entries(nets)) {
    if (!Array.isArray(addresses)) continue;
    for (const info of addresses) {
      const isV4 = info.family === "IPv4" || info.family === 4;
      if (!isV4 || info.internal) continue;
      if (!parseIpv4(info.address, false)) continue;
      results.push({
        ifaceName,
        address: info.address,
        netmask: parseIpv4(info.netmask, false) ? info.netmask : "255.255.255.0",
      });
    }
  }

  return results;
}

// === Helper: IP PC benar-benar bisa dipakai sebagai alamat sumber saat ini? ===
// Tanya langsung ke Windows lewat bind(): gagal bila IP tidak terpasang, kabelnya dicabut (Tentative),
// atau bentrok (Duplicate) — tanpa bergantung pada daftar adaptor.
function canBindIp(ip) {
  return new Promise((resolve) => {
    const sock = dgram.createSocket("udp4");
    sock.once("error", () => {
      try {
        sock.close();
      } catch (_) {}
      resolve(false);
    });
    sock.bind(0, ip, () => {
      sock.close();
      resolve(true);
    });
  });
}

// === Helper: Cek apakah 2 IP berada pada subnet stasiun yang sama ===
function isSameStationSubnet(pcIp, elixsIp, netmask = "255.255.255.0") {
  const pcInt = ipToUint32(pcIp);
  const elixsInt = ipToUint32(elixsIp);
  const maskInt = ipToUint32(netmask);

  const sameByNicMask = ((pcInt & maskInt) >>> 0) === ((elixsInt & maskInt) >>> 0);
  const sameSlash24 = ((pcInt & 0xffffff00) >>> 0) === ((elixsInt & 0xffffff00) >>> 0);

  return sameByNicMask && sameSlash24;
}

// === Helper: Parse config.ini mendukung [PC] (2 IP) & [ELIXS1]..[ELIXS3] (masing-masing 2 IP) ===
function parseMultiConfigIni(content) {
  if (!content || typeof content !== "string") {
    return { valid: false, reason: `File ${CONFIG_FILENAME} kosong.` };
  }

  const { pc: rawPc, units: rawUnits } = readRawIni(content);

  // Validasi IP PC (1 atau 2 IP)
  const pcIps = [];
  for (const [slot, rawVal] of [["ip1", rawPc.ip1], ["ip2", rawPc.ip2]]) {
    if (!rawVal) continue;
    const parsed = parseIpv4(rawVal, false);
    if (!parsed) {
      return { valid: false, reason: `Nilai [PC] ${slot} (${rawVal}) bukan alamat IPv4 yang valid.` };
    }
    if (pcIps.some((p) => p.ip === parsed.ip)) {
      return { valid: false, reason: `[PC] ip1 dan ip2 tidak boleh memakai IP yang sama (${parsed.ip}).` };
    }
    pcIps.push({ slot: slot.toUpperCase(), ip: parsed.ip });
  }

  if (pcIps.length === 0) {
    return {
      valid: false,
      reason:
        `Bagian [PC] pada ${CONFIG_FILENAME} belum memiliki alamat IP.\n` +
        `Isi minimal ip1 (dan ip2 untuk redundansi Dual-LAN).`,
    };
  }

  // Validasi Unit ELIXS (minimal 1 unit, maksimal 3 unit, tiap unit 1-2 IP)
  const units = [];
  const seenElixsIps = new Set();

  for (let idx = 1; idx <= MAX_ELIXS_UNITS; idx++) {
    const u = rawUnits[idx];
    if (!u.ip1 && !u.ip2) continue;

    const unitName = (u.name || `ELIXS-${idx}`).replace(/^['"]|['"]$/g, "").trim() || `ELIXS-${idx}`;
    const endpoints = [];

    for (const [slot, rawVal] of [["ip1", u.ip1], ["ip2", u.ip2]]) {
      if (!rawVal) continue;
      const parsed = parseIpv4(rawVal, true);
      if (!parsed) {
        return {
          valid: false,
          reason: `Nilai [ELIXS${idx}] ${slot} (${rawVal}) bukan alamat IPv4 yang valid.`,
        };
      }
      if (pcIps.some((p) => p.ip === parsed.ip)) {
        return {
          valid: false,
          reason: `[ELIXS${idx}] ${slot} (${parsed.ip}) bentrok dengan alamat IP milik [PC].`,
        };
      }
      if (endpoints.some((e) => e.ip === parsed.ip)) {
        return {
          valid: false,
          reason: `[ELIXS${idx}] ip1 dan ip2 tidak boleh memakai IP yang sama (${parsed.ip}).`,
        };
      }
      if (seenElixsIps.has(parsed.ip)) {
        return {
          valid: false,
          reason: `Alamat IP ${parsed.ip} pada [ELIXS${idx}] duplikat dengan unit ELIXS lainnya.`,
        };
      }
      seenElixsIps.add(parsed.ip);
      endpoints.push({
        slot: slot === "ip1" ? "LAN 1 (Utama)" : "LAN 2 (Cadangan)",
        slotKey: slot,
        ip: parsed.ip,
        hostPort: parsed.hostPort,
      });
    }

    const primaryEndpoint = endpoints[0];
    units.push({
      index: idx,
      name: unitName,
      folderTag: `${sanitizeFolderName(unitName)}_${primaryEndpoint.ip}`,
      endpoints,
    });
  }

  if (units.length === 0) {
    return {
      valid: false,
      reason:
        `Belum ada unit ElectroLogIXS yang dikonfigurasi pada ${CONFIG_FILENAME}.\n` +
        `Isi minimal bagian [ELIXS1] dengan ip1 dan ip2.`,
    };
  }

  return { valid: true, pcIps, units };
}

// === Lokasi Tunggal config.ini di Folder Instalasi Aplikasi ===
function getLockedConfigPath() {
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    return path.normalize(path.join(process.env.PORTABLE_EXECUTABLE_DIR, CONFIG_FILENAME));
  }
  if (app.isPackaged) {
    return path.normalize(path.join(path.dirname(app.getPath("exe")), CONFIG_FILENAME));
  }
  return path.normalize(path.join(app.getAppPath(), CONFIG_FILENAME));
}

// === Validasi Pasangan Dual-LAN PC & Seluruh Unit ELIXS (1 s.d. 3 Unit) ===
async function validateAccessAndResolveConfig() {
  const configPath = getLockedConfigPath();
  const localInterfaces = getLocalIpv4Interfaces();
  const detectedLocalIps = localInterfaces.map((i) => i.address);

  if (!fs.existsSync(configPath) || !fs.statSync(configPath).isFile()) {
    return {
      authorized: false,
      pcIps: [],
      units: [],
      source: configPath,
      detectedLocalIps,
      error:
        `File konfigurasi tidak ditemukan di folder instalasi:\n${configPath}\n` +
        `Pastikan instalasi utuh atau hubungi Administrator untuk memulihkan ${CONFIG_FILENAME}.`,
    };
  }

  let content = "";
  try {
    content = fs.readFileSync(configPath, "utf8");
  } catch (err) {
    return {
      authorized: false,
      pcIps: [],
      units: [],
      source: configPath,
      detectedLocalIps,
      error: `Gagal membaca ${configPath}: ${err.message}`,
    };
  }

  const parsed = parseMultiConfigIni(content);
  if (!parsed.valid) {
    return {
      authorized: false,
      pcIps: [],
      units: [],
      source: configPath,
      detectedLocalIps,
      error:
        `Konfigurasi pada ${configPath} tidak valid:\n${parsed.reason}\n\n` +
        `(Administrator dapat mengedit file tersebut menggunakan Notepad -> Run as administrator).`,
    };
  }

  // Tandai status aktif tiap IP PC: aktif = Windows mengizinkan IP ini dipakai sebagai alamat sumber saat ini
  const enrichedPcIps = await Promise.all(
    parsed.pcIps.map(async (pcEntry) => {
      const matchedNic = localInterfaces.find((nic) => nic.address === pcEntry.ip);
      return {
        ...pcEntry,
        active: await canBindIp(pcEntry.ip),
        ifaceName: matchedNic ? matchedNic.ifaceName : null,
        netmask: matchedNic ? matchedNic.netmask : "255.255.255.0",
      };
    })
  );

  // Validasi 1: Setiap IP ELIXS wajib satu subnet/stasiun dengan minimal satu IP PC resmi di config.ini
  for (const unit of parsed.units) {
    for (const ep of unit.endpoints) {
      // Utamakan pasangan posisi yang sejajar (PC ip1 <-> ELIXS ip1, PC ip2 <-> ELIXS ip2)
      const preferredPc = enrichedPcIps.find((p) => p.slot.toLowerCase() === ep.slotKey);
      const matchingPcList = [];
      if (preferredPc && isSameStationSubnet(preferredPc.ip, ep.ip, preferredPc.netmask)) {
        matchingPcList.push(preferredPc);
      }
      for (const p of enrichedPcIps) {
        if (!matchingPcList.includes(p) && isSameStationSubnet(p.ip, ep.ip, p.netmask)) {
          matchingPcList.push(p);
        }
      }

      if (matchingPcList.length === 0) {
        const pcSummary = enrichedPcIps.map((p) => p.ip).join(" / ");
        return {
          authorized: false,
          pcIps: enrichedPcIps,
          units: parsed.units,
          source: configPath,
          detectedLocalIps,
          error:
            `Akses Lintas Subnet/Stasiun Ditolak!\n` +
            `Target ${unit.name} (${ep.slot}: ${ep.hostPort}) tidak berada pada subnet yang sama dengan IP PC stasiun (${pcSummary}).`,
        };
      }

      ep.pairedPcIps = matchingPcList;
    }
  }

  // Validasi 2: Minimal salah satu IP PC resmi (LAN 1 atau LAN 2) wajib benar-benar aktif di kartu jaringan PC ini
  const activePcIps = enrichedPcIps.filter((p) => p.active);
  if (activePcIps.length === 0) {
    const expectedText = enrichedPcIps.map((p) => p.ip).join(" atau ");
    const detectedText = detectedLocalIps.length > 0 ? detectedLocalIps.join(", ") : "tidak ada jaringan aktif";
    return {
      authorized: false,
      pcIps: enrichedPcIps,
      units: parsed.units,
      source: configPath,
      detectedLocalIps,
      error:
        `Akses Ditolak! PC ini (IP terdeteksi: ${detectedText}) tidak memiliki kartu jaringan yang cocok dengan PC resmi stasiun (${expectedText}).\n\n` +
        `Jika ini PC stasiun baru, Administrator dapat menyesuaikan ${configPath} melalui Notepad (Run as administrator).`,
    };
  }

  // Susun daftar rute failover yang aktif untuk masing-masing unit ELIXS
  const resolvedUnits = parsed.units.map((unit) => {
    const candidateRoutes = [];
    for (const ep of unit.endpoints) {
      for (const pc of ep.pairedPcIps) {
        if (pc.active) {
          candidateRoutes.push({
            slotLabel: ep.slot,
            slotKey: ep.slotKey,
            pcIp: pc.ip,
            ifaceName: pc.ifaceName,
            elixsIp: ep.ip,
            elixsHostPort: ep.hostPort,
          });
        }
      }
    }
    return {
      index: unit.index,
      name: unit.name,
      folderTag: unit.folderTag,
      endpoints: unit.endpoints.map((e) => ({
        slot: e.slot,
        slotKey: e.slotKey,
        ip: e.ip,
        hostPort: e.hostPort,
      })),
      candidateRoutes,
    };
  });

  return {
    authorized: true,
    pcIps: enrichedPcIps,
    units: resolvedUnits,
    source: configPath,
    detectedLocalIps,
  };
}

// === Helper: Buat HTTP client terikat (bound) ke kartu jaringan PC spesifik ===
function createBoundHttpClient(baseUrl, localIp, timeoutMs) {
  const httpAgent = new httpModule.Agent({
    localAddress: localIp,
    keepAlive: false,
  });
  return axios.create({
    baseURL: baseUrl,
    timeout: timeoutMs,
    httpAgent,
  });
}

// === Helper: Format tanggal berdasarkan zona waktu lokal PC (WIB), bukan UTC ===
function getLocalDateInfo(date = new Date()) {
  const yyyy = String(date.getFullYear());
  const yy = yyyy.slice(-2);
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return {
    todayPrefix: `${mm}-${dd}-${yy}`, // Format baris log XP4: MM-DD-YY
    folderName: `${yyyy}-${mm}-${dd}`, // Format nama folder lokal: YYYY-MM-DD
  };
}

// === Helper: Retensi otomatis menghapus folder tanggal > 90 hari di Desktop/Logs ===
function cleanupOldLogs(retentionDays = RETENTION_DAYS, referenceDate = new Date()) {
  const logsRootDir = path.join(app.getPath("desktop"), "Logs");
  const deletedFolders = [];
  const errors = [];

  if (!fs.existsSync(logsRootDir)) {
    return { retentionDays, deletedFolders, errors };
  }

  const todayMidnight = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );
  const msPerDay = 24 * 60 * 60 * 1000;

  let entries = [];
  try {
    entries = fs.readdirSync(logsRootDir, { withFileTypes: true });
  } catch (err) {
    errors.push({ folder: logsRootDir, error: err.message });
    return { retentionDays, deletedFolders, errors };
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;

    const match = entry.name.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) continue;

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const folderDate = new Date(year, month - 1, day);

    if (
      folderDate.getFullYear() !== year ||
      folderDate.getMonth() !== month - 1 ||
      folderDate.getDate() !== day
    ) {
      continue;
    }

    const ageDays = Math.round((todayMidnight.getTime() - folderDate.getTime()) / msPerDay);
    if (ageDays > retentionDays) {
      const targetPath = path.join(logsRootDir, entry.name);
      try {
        fs.rmSync(targetPath, { recursive: true, force: true });
        deletedFolders.push(entry.name);
        console.log(`🗑️ Retensi ${retentionDays} hari: menghapus folder log lama (${ageDays} hari):`, targetPath);
      } catch (err) {
        errors.push({ folder: entry.name, error: err.message });
        console.warn(`⚠️ Gagal menghapus folder log lama ${targetPath}:`, err.message);
      }
    }
  }

  return { retentionDays, deletedFolders, errors };
}

// === Login ke 1 rute spesifik (localPcIp -> targetBaseUrl) ===
async function doLoginOnRoute(baseUrl, localPcIp) {
  const LOGIN_CONFIG = {
    username: "admin",
    password: "admin",
    loginPath: "/login.cgi",
  };

  const http = createBoundHttpClient(baseUrl, localPcIp, 8000);
  console.log(`🔐 Mencoba login dari ${localPcIp} ke ${baseUrl}...`);

  const loginPage = await http.get("/login.html");
  const html = String(loginPage.data || "");
  const loc = html.match(/name="locationID"[^>]*value="([^"]+)"/);
  const tmp = html.match(/name="tempSessionID"[^>]*value="([^"]+)"/);
  if (!loc || !tmp) throw new Error("Token login tidak ditemukan pada halaman perangkat!");

  const locationID = loc[1];
  const tempSessionID = tmp[1];

  const innerHash = crypto.createHmac("md5", locationID).update(LOGIN_CONFIG.password).digest("hex").toUpperCase();
  const finalHash = crypto.createHmac("md5", tempSessionID).update(innerHash).digest("hex").toUpperCase();

  const cookie = `SessionID=${tempSessionID}`;
  const data = new URLSearchParams({
    query_name: "logon",
    username: LOGIN_CONFIG.username,
    password: "",
    locationID,
    tempSessionID,
    hash: finalHash,
  });

  const res = await http.post(LOGIN_CONFIG.loginPath, data, {
    headers: { Cookie: cookie, "Content-Type": "application/x-www-form-urlencoded" },
  });

  const cookies = res.headers["set-cookie"];
  if (cookies) {
    const found = cookies.find((c) => c.includes("SessionID="));
    if (found) {
      const sessionCookie = found.split(";")[0];
      console.log("✅ Login sukses! Cookie:", sessionCookie);
      return sessionCookie;
    }
  }
  console.log("✅ Cookie sementara digunakan:", cookie);
  return cookie;
}

const MAX_RELOGIN_ATTEMPTS = 2;

function delayMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// === Helper: Deteksi apakah respons HTTP terlempar kembali ke halaman login (Session Kicked / Expired) ===
function isRedirectedToLoginPage(res, html) {
  const lowerHtml = String(html || "").toLowerCase();
  const responseUrl = String(res?.request?.res?.responseUrl || "").toLowerCase();

  if (responseUrl.includes("login.html") || responseUrl.includes("login.cgi")) {
    return true;
  }
  // Halaman yang memuat blok log <pre> adalah halaman log yang sah, walau ada link/teks "login.html" di dalamnya
  if (/<pre[\s>]/i.test(html)) {
    return false;
  }
  if (lowerHtml.includes("login.html")) {
    return true;
  }
  if (lowerHtml.includes('name="tempsessionid"') || lowerHtml.includes('name="locationid"')) {
    return true;
  }
  return false;
}

// ponytail: batas pengaman bila perangkat tak pernah mengulang halaman terakhir; naikkan jika log per hari > 1000 halaman
const MAX_PAGES = 1000;
// Awal entri log perangkat: "MM-DD-YY HH:MM..." (nama variabel seperti "10-20-30    =T" bukan awal entri)
const LOG_ENTRY_START = /^\d\d-\d\d-\d\d \d\d:\d\d/;

function decodeHtmlEntities(text) {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

function countPrefixedLines(filePath, prefix) {
  try {
    return fs.readFileSync(filePath, "utf8").split("\n").filter((l) => l.startsWith(prefix)).length;
  } catch (_) {
    return 0;
  }
}

// File log kemarin yang terakhir ditulis sebelum tengah malam belum memuat jam-jam terakhirnya
function wasWrittenBefore(filePath, date) {
  try {
    return fs.statSync(filePath).mtimeMs < date.getTime();
  } catch (_) {
    return false;
  }
}

// Urutan langkah download per unit, untuk teks progres "Langkah 3/5: membaca Data Log"
const STEP_LABELS = { system: "System Log", config: "Config Log", data: "Data Log", gda_vital: "GDA Vital", gda_nonvital: "GDA Non-Vital" };
const stepText = (name, verb) =>
  `Langkah ${Object.keys(STEP_LABELS).indexOf(name) + 1}/${Object.keys(STEP_LABELS).length}: ${verb} ${STEP_LABELS[name]}`;
const percentOf = (done, total) => (total > 0 ? Math.min(100, Math.round((done / total) * 100)) : undefined);
const kb = (bytes) => `${Math.round(bytes / 1024)} KB`;

// === Download 1 jenis log pada rute & subfolder unit spesifik (dengan proteksi Session Kick) ===
// targets: [{ prefix: "MM-DD-YY", dir }] — elemen pertama = hari ini, opsional kedua = kemarin
// report(teks, persen, live): live = hanya memperbarui baris progres, tidak masuk log aktivitas
async function downloadUnitLogType(baseUrl, localPcIp, sessionState, type, targets, report = () => {}) {
  const step = stepText(type, "membaca");
  report(`${step}…`);
  const http = createBoundHttpClient(baseUrl, localPcIp, 10000);
  const map = {
    system: { path: "/diagnostics_system_log.html", kind: "errlog" },
    config: { path: "/diagnostics_configuration_log.html", kind: "usrlog" },
    data: { path: "/diagnostics_data_log.html", kind: "reclog" },
  };
  const { path: p, kind } = map[type];

  let page = 1;
  let reloginAttempts = 0;
  let lastBody = "";
  let repeated = false;
  const collected = targets.map(() => ({ text: "", count: 0 }));

  while (page <= MAX_PAGES) {
    const url = `${p}?kind=${kind}&page=${page}`;
    const res = await http.get(url, { headers: { Cookie: sessionState.cookie } });
    const html = String(res.data ?? "");

    // Jika sesi terlempar ke login.html di halaman ke-1 maupun halaman ke-2 dst., JANGAN break diam-diam!
    if (isRedirectedToLoginPage(res, html)) {
      reloginAttempts++;
      if (reloginAttempts > MAX_RELOGIN_ATTEMPTS) {
        throw new Error(
          `Sesi login terputus berulang kali pada ${type}.log halaman ${page} ` +
            `(terlempar ke login.html — kemungkinan perangkat sedang diakses PC/pengguna lain secara bersamaan). ` +
            `Penyimpanan ${type}.log dibatalkan agar data log tidak terpotong.`
        );
      }

      const warnMsg = `Sesi terputus pada ${type}.log halaman ${page}, mencoba login ulang (${reloginAttempts}/${MAX_RELOGIN_ATTEMPTS})...`;
      console.warn(`⚠️ ${warnMsg}`);
      report(`⚠️ ${warnMsg}`);

      await delayMs(700);
      sessionState.cookie = await doLoginOnRoute(baseUrl, localPcIp);
      sessionState.warnings.push(
        `Sesi sempat terputus pada ${type}.log (halaman ${page}), namun berhasil login ulang otomatis dan data tetap utuh.`
      );
      // Ulangi halaman (page) yang sama tanpa menaikkan nomor page agar tidak ada halaman terlewat
      continue;
    }

    // Nomor halaman dari perangkat ("Page 12 of 92"); bila tidak ada, cukup nomor halaman tanpa persen
    const of = html.match(/Page\s+(\d+)\s+of\s+(\d+)/i);
    const pct = of ? percentOf(Number(of[1]), Number(of[2])) : undefined;
    report(of ? `${step} — halaman ${of[1]} dari ${of[2]} (${pct}%)` : `${step} — halaman ${page}`, pct, true);

    const match = html.match(/<pre[^>]*>([\s\S]*?)<\/pre>/i);
    if (!match) break;
    const logText = decodeHtmlEntities(match[1].trim().replace(/<[^>]+>/g, ""));
    if (!logText) break;

    const lines = logText.split(/\r?\n/);
    // Isi halaman tanpa teks pembukanya ("Page 12 of 92" ikut berubah bila nomor halaman bergeser)
    const body = lines.slice(Math.max(lines.findIndex((line) => LOG_ENTRY_START.test(line)), 0)).join("\n");
    if (body === lastBody) {
      // Isi sama dengan halaman sebelumnya: akhir log (perangkat mengulang halaman terakhir), atau entri baru membuka
      // halaman baru di tengah download sehingga semua halaman lama bergeser satu nomor.
      // Lewati satu kali agar download tidak terpotong; dua kali berturut-turut = benar-benar akhir log.
      if (repeated) break;
      repeated = true;
      page++;
      continue;
    }
    repeated = false;

    // Satu entri = baris berawalan tanggal + baris lanjutannya (Data Log: nilai variabel "S4-IND =T" di bawah judul entri).
    // Baris lanjutan ikut tanggal entrinya; teks sebelum entri pertama di tiap halaman ("Page 1 of 92") dibuang.
    targets.forEach((t, i) => {
      const kept = [];
      let keep = false;
      let entries = 0;
      for (const line of lines) {
        if (LOG_ENTRY_START.test(line)) {
          keep = line.startsWith(t.prefix);
          if (keep) entries++;
        }
        if (keep) kept.push(line);
      }
      if (entries > 0) {
        // CRLF seperti file hasil tombol Download di web perangkat (terbaca rapi di Notepad Windows versi lama)
        collected[i].text += `\r\n--- Page ${page} ---\r\n${kept.join("\r\n").trimEnd()}\r\n`;
        collected[i].count += entries;
      }
    });
    lastBody = body;
    page++;
  }

  const saved = targets.map((t, i) => {
    const filePath = path.join(t.dir, `${type}.log`);
    const savedCount = countPrefixedLines(filePath, t.prefix);
    // Download tiap jam menimpa file: jangan sampai isi perangkat yang lebih pendek (reset/rotasi) menghapus log tersimpan
    if (collected[i].count < savedCount) {
      sessionState.warnings.push(
        `${type}.log (${t.prefix}): perangkat hanya mengirim ${collected[i].count} baris, lebih sedikit dari ` +
          `${savedCount} baris yang sudah tersimpan — file lama dipertahankan.`
      );
      const now = new Date();
      fs.utimesSync(filePath, now, now); // tandai sudah dicek agar file kemarin tidak dicoba ulang tiap jam
      return { file: filePath, count: savedCount };
    }
    fs.mkdirSync(t.dir, { recursive: true });
    fs.writeFileSync(filePath, collected[i].text || "Tidak ada log baru hari ini.\r\n", "utf8");
    console.log(`✅ ${type} log saved:`, filePath);
    return { file: filePath, count: collected[i].count };
  });

  report(`${STEP_LABELS[type]} tersimpan (${saved[0].count} baris)`);
  return saved[0]; // file hari ini + jumlah baris log di dalamnya
}

// === GDA Data Log (Vital & Non-Vital) ===
// Tombol Download di halaman GDA Data Logs hanya membuka file ini (GET biasa + cookie sesi); tidak ada tampilan HTML-nya.
// File disimpan utuh untuk software GDA. Isinya mencatat keadaan variabel di setiap kejadian Vital / Non-Vital Recorder.
const GDA_FILES = { gda_vital: "/IXS_Vital_GDA_Data.log", gda_nonvital: "/IXS_Non_Vital_GDA_Data.log" };

// Jumlah record bila file GDA utuh: tiap baris diakhiri checksum 2 digit hex (jumlah kode karakter mod 256)
// dan baris terakhir "END OF DATA". Selain itu null (unduhan terputus, halaman login, pesan error perangkat).
function countGdaRecords(text) {
  const lines = text.split(/\r?\n/).filter(Boolean);
  if (!/^END OF DATA[0-9A-F]{2}$/.test(lines[lines.length - 1] || "")) return null;
  let records = 0;
  for (const line of lines) {
    let sum = 0;
    for (let i = 0; i < line.length - 2; i++) sum += line.charCodeAt(i);
    if ((sum & 255).toString(16).toUpperCase().padStart(2, "0") !== line.slice(-2)) return null;
    if (/^\d{14}/.test(line)) records++;
  }
  return records;
}

// Gagal GDA hanya menjadi peringatan: system/config/data log unit ini sudah tersimpan
async function downloadGdaLogs(baseUrl, localPcIp, sessionState, dir, report = () => {}) {
  // ponytail: batas 2 menit tanpa data dari perangkat; naikkan bila GDA lapangan sangat besar dan perangkat lama menyiapkannya
  const http = createBoundHttpClient(baseUrl, localPcIp, 120000);
  const counts = {};
  for (const [name, url] of Object.entries(GDA_FILES)) {
    const step = stepText(name, "mengunduh");
    report(`${step}…`);
    // Persen hanya bila perangkat mengirim ukuran file (Content-Length); selain itu jumlah KB yang sudah diterima
    const onDownloadProgress = ({ loaded, total }) => {
      const pct = percentOf(loaded, total);
      report(`${step} — ${kb(loaded)}${pct === undefined ? "" : ` dari ${kb(total)} (${pct}%)`}`, pct, true);
    };
    try {
      let data;
      for (let attempt = 0; ; attempt++) {
        const res = await http.get(url, { headers: { Cookie: sessionState.cookie }, responseType: "arraybuffer", onDownloadProgress });
        data = Buffer.from(res.data);
        if (!isRedirectedToLoginPage(res, data.toString("latin1"))) break;
        if (attempt === MAX_RELOGIN_ATTEMPTS) throw new Error("sesi login terputus berulang kali");
        await delayMs(700);
        sessionState.cookie = await doLoginOnRoute(baseUrl, localPcIp);
        sessionState.warnings.push(`Sesi sempat terputus pada ${name}.log, namun berhasil login ulang otomatis.`);
      }
      const text = data.toString("latin1");
      const records = countGdaRecords(text);
      if (records === null) throw new Error(`isi dari perangkat bukan file GDA utuh (${data.length} byte)`);

      const file = path.join(dir, `${name}.log`);
      const saved = fs.existsSync(file) ? fs.readFileSync(file, "latin1") : "";
      const firstRecord = (t) => (t.match(/^\d{14}.*$/m) || [""])[0];
      // Log GDA perangkat hanya bertambah sampai dihapus (mis. restart). Record pertama berbeda = log sudah dimulai ulang,
      // record lama hanya tinggal di file ini: simpan dengan nama lain (berapa pun jumlah record barunya), jangan ditimpa
      if (firstRecord(saved) && firstRecord(saved) !== firstRecord(text)) {
        const kept = path.join(dir, `${name}_lama_${new Date().toTimeString().slice(0, 8).replace(/:/g, "")}.log`);
        fs.renameSync(file, kept);
        sessionState.warnings.push(
          `${name}.log: log GDA di perangkat dimulai ulang (kemungkinan terhapus karena restart) — ` +
            `file sebelumnya disimpan sebagai ${path.basename(kept)}.`
        );
      }
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file, data);
      counts[name] = records;
      report(`${STEP_LABELS[name]} tersimpan (${records} record, ${kb(data.length)})`);
    } catch (err) {
      const msg = `${name}.log tidak diunduh (${err.message}); dicoba lagi pada jadwal berikutnya.`;
      sessionState.warnings.push(msg);
      report(msg);
    }
  }
  return counts;
}

// === Eksekusi Download 1 Unit ELIXS dengan Otomatis Failover IP 1 -> IP 2 ===
async function downloadSingleElixsUnit(unit, dates, sendProgress, unitPos, totalUnits) {
  const logsRoot = path.join(app.getPath("desktop"), "Logs");
  const unitLogsDir = path.join(logsRoot, dates.today.folderName, unit.folderTag);
  const prevLogsDir = path.join(logsRoot, dates.yesterday.folderName, unit.folderTag);
  // Run pertama setelah tengah malam juga melengkapi file kemarin (jam terakhir sebelum 00:00)
  const targetsFor = (type) => {
    const targets = [{ prefix: dates.today.todayPrefix, dir: unitLogsDir }];
    if (wasWrittenBefore(path.join(prevLogsDir, `${type}.log`), dates.todayMidnight)) {
      targets.push({ prefix: dates.yesterday.todayPrefix, dir: prevLogsDir });
    }
    return targets;
  };
  const attemptErrors = [];

  if (!unit.candidateRoutes || unit.candidateRoutes.length === 0) {
    return {
      unitName: unit.name,
      folderTag: unit.folderTag,
      success: false,
      error: `Tidak ada kartu jaringan PC yang aktif untuk subnet ${unit.name} (periksa koneksi kabel LAN 1 / LAN 2).`,
      attemptErrors,
    };
  }

  // live = hanya memperbarui baris progres (per halaman / per KB), tidak masuk log aktivitas
  const report = (message, percent, live = false) =>
    sendProgress({ message: `[${unitPos}/${totalUnits}] ${unit.name} · ${message}`, percent, live });

  for (const route of unit.candidateRoutes) {
    const baseUrl = `http://${route.elixsHostPort}`;
    const via = `${route.slotLabel} (${route.pcIp} → ${route.elixsHostPort})`;
    report(`Menghubungi melalui ${via}…`);

    try {
      const sessionState = { cookie: await doLoginOnRoute(baseUrl, route.pcIp), warnings: [] };
      report(`Terhubung melalui ${via}`);

      const files = {};
      const lineCounts = {};
      for (const type of ["system", "config", "data"]) {
        const saved = await downloadUnitLogType(baseUrl, route.pcIp, sessionState, type, targetsFor(type), report);
        files[type] = saved.file;
        lineCounts[type] = saved.count;
      }
      // GDA paling akhir: transfer file besar bisa membuat web perangkat tidak aktif beberapa menit
      Object.assign(lineCounts, await downloadGdaLogs(baseUrl, route.pcIp, sessionState, unitLogsDir, report));

      return {
        unitName: unit.name,
        folderTag: unit.folderTag,
        success: true,
        // Memakai LAN 2 bukan peringatan; jalur yang dipakai tampil di kolom Jalur. Hanya bila LAN 1 dicoba lalu gagal,
        // alasannya dicatat di riwayat CSV.
        failoverNote: attemptErrors.length > 0 ? `Jalur utama gagal (${attemptErrors[0]})` : null,
        sessionWarnings: sessionState.warnings,
        routeUsed: route,
        cookie: sessionState.cookie,
        unitLogsDir,
        files,
        lineCounts,
      };
    } catch (err) {
      const errMsg = `${route.slotLabel} (${route.pcIp} -> ${route.elixsHostPort}): ${err.message}`;
      attemptErrors.push(errMsg);
      console.warn(`⚠️ Gagal pada ${unit.name} ${errMsg}`);
      report(`${route.slotLabel} gagal: ${err.message}`);
    }
  }

  return {
    unitName: unit.name,
    folderTag: unit.folderTag,
    success: false,
    error: attemptErrors.join(" | "),
    attemptErrors,
  };
}

// === IPC: Informasi Versi & Konfirmasi Notifikasi Update Offline ===
ipcMain.handle("get-version-info", async () => {
  return getVersionAndUpdateInfo(true);
});

ipcMain.handle("acknowledge-update", async () => {
  try {
    return acknowledgeCurrentVersion();
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// === IPC: Baca Status Konfigurasi Dual-LAN & Multi-ELIXS (Read-Only) ===
ipcMain.handle("get-ip-config", async () => {
  const retention = cleanupOldLogs(RETENTION_DAYS);
  const accessCheck = await validateAccessAndResolveConfig();
  return { ...accessCheck, retention };
});

// Dibuka otomatis dari Startup (--autostart, lihat installer.nsh): switch & ELIXS bisa sedang ikut menyala bersama PC
// (mis. setelah listrik padam). Bukan uptime Windows: Fast Startup tidak me-reset uptime saat PC dinyalakan.
// ponytail: tunda tetap 5 menit; naikkan bila ELIXS di lapangan butuh waktu boot lebih lama.
const AUTOSTART_DELAY_MS = 5 * 60 * 1000;
ipcMain.handle("get-first-run-delay", () => (process.argv.includes("--autostart") ? AUTOSTART_DELAY_MS : 0));

// === IPC: Editor config.ini di dalam aplikasi (config dibaca ulang tiap siklus download, jadi tanpa restart) ===
ipcMain.handle("read-config", () => {
  const configPath = getLockedConfigPath();
  let content = "";
  try {
    content = fs.readFileSync(configPath, "utf8");
  } catch (_) {}
  return { path: configPath, content };
});

// Folder instalasi (Program Files) hanya bisa ditulis Administrator: penyalinan dijalankan lewat UAC Windows.
// Path dikirim lewat variabel lingkungan + perintah ter-encode agar spasi/tanda kutip pada path tidak merusak perintah.
// Berhasil/tidaknya dinilai pemanggil dari isi file sesudahnya (UAC dibatalkan = file tidak berubah).
function copyFileAsAdmin(src, dst) {
  const script =
    "Start-Process -FilePath (Join-Path ([Environment]::SystemDirectory) 'cmd.exe') -Verb RunAs -Wait -WindowStyle Hidden " +
    "-ArgumentList ('/d /c copy /Y \"{0}\" \"{1}\"' -f $env:ELECTROLOG_SRC, $env:ELECTROLOG_DST)";
  return new Promise((resolve) => {
    execFile(
      path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
      ["-NoProfile", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
      { env: { ...process.env, ELECTROLOG_SRC: src, ELECTROLOG_DST: dst }, windowsHide: true },
      () => resolve()
    );
  });
}

async function saveConfigIni(content) {
  if (typeof content !== "string" || content.length > 65536) {
    return { success: false, error: "Isi konfigurasi tidak valid." };
  }
  const parsed = parseMultiConfigIni(content);
  if (!parsed.valid) return { success: false, error: parsed.reason };

  const configPath = getLockedConfigPath();
  const text = content.replace(/\r?\n/g, "\r\n");
  const readSaved = () => {
    try {
      return fs.readFileSync(configPath, "utf8");
    } catch (_) {
      return null;
    }
  };
  // Isi tidak berubah: tidak perlu menulis, jadi tidak perlu meminta izin Administrator
  if (readSaved() === text) return { success: true };

  try {
    fs.writeFileSync(configPath, text, "utf8");
  } catch (err) {
    if (err.code !== "EPERM" && err.code !== "EACCES") {
      return { success: false, error: `Gagal menyimpan ${configPath}: ${err.message}` };
    }
    const tmpPath = path.join(os.tmpdir(), `electrolog-config-${process.pid}.ini`);
    fs.writeFileSync(tmpPath, text, "utf8");
    await copyFileAsAdmin(tmpPath, configPath);
    fs.rmSync(tmpPath, { force: true });
  }

  return readSaved() === text
    ? { success: true }
    : { success: false, error: `Tidak dapat menyimpan ${configPath}.\nDiperlukan izin Administrator Windows.` };
}

ipcMain.handle("save-config", (_event, content) => saveConfigIni(content));

// === Riwayat download: CSV per bulan di C:\ProgramData\ElectroLogIXS\riwayat (tidak ikut terhapus saat upgrade) ===
// Baris "sep=;" membuat Excel locale Indonesia maupun US langsung membaca per kolom.
// Excel mengabaikan "sep=" bila ada BOM, jadi isi sel dibatasi ke ASCII.
const HISTORY_HEADER =
  "sep=;\r\nWaktu;Unit;Status;Jalur;IP PC;IP ELIXS;Baris System;Baris Config;Baris Data;Keterangan\r\n";

function csvCell(value) {
  return String(value ?? "-")
    .replace(/\s*[\r\n]+\s*/g, " ")
    .replace(/[;"]/g, ",")
    .replace(/[^\x20-\x7E]/g, "-");
}

function appendHistory(now, rows) {
  try {
    const dir = path.join(process.env.ProgramData, "ElectroLogIXS", "riwayat");
    const file = path.join(dir, `riwayat-download-${getLocalDateInfo(now).folderName.slice(0, 7)}.csv`);
    const time = `${getLocalDateInfo(now).folderName} ${now.toTimeString().slice(0, 8)}`;
    const csv = rows.map((r) => [time, ...r].map(csvCell).join(";")).join("\r\n") + "\r\n";
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(file, fs.existsSync(file) ? csv : HISTORY_HEADER + csv, "utf8");
  } catch (err) {
    // Mis. file bulan berjalan sedang dibuka di Excel (terkunci): download tetap sukses, hanya baris riwayat ini yang terlewat
    console.warn("⚠️ Gagal menulis riwayat download:", err.message);
  }
}

function historyRow(r) {
  if (!r.success) return [r.unitName, "GAGAL", "-", "-", "-", "-", "-", "-", r.error];
  const notes = [r.failoverNote, ...r.sessionWarnings].filter(Boolean).join(" | ");
  const { routeUsed: route, lineCounts: c } = r;
  return [r.unitName, "BERHASIL", route.slotLabel, route.pcIp, route.elixsHostPort, c.system, c.config, c.data, notes];
}

// === IPC: Start Download untuk Seluruh Unit ELIXS (1 s.d. 3 Unit) ===
// Jadwal per jam, klik manual, dan Ctrl+R yang bertabrakan ikut menunggu proses yang sama.
// Dua proses paralel = dua login ke perangkat yang sama = saling menendang sesi.
let activeDownload = null;
ipcMain.handle("start-download", (event) => {
  if (!activeDownload) {
    activeDownload = runDownload(event).finally(() => {
      activeDownload = null;
    });
  }
  return activeDownload;
});

async function runDownload(event) {
  const now = new Date();
  const retention = cleanupOldLogs(RETENTION_DAYS, now);
  const accessCheck = await validateAccessAndResolveConfig();

  if (!accessCheck.authorized) {
    notify("⛔ ElectroLogIXS: Download log gagal", accessCheck.error.split("\n")[0]);
    appendHistory(now, [["-", "DITOLAK", "-", "-", "-", "-", "-", "-", accessCheck.error]]);
    return {
      success: false,
      authorized: false,
      pcIps: accessCheck.pcIps,
      units: accessCheck.units,
      ipSource: accessCheck.source,
      detectedLocalIps: accessCheck.detectedLocalIps,
      error: accessCheck.error,
      retention,
    };
  }

  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dates = {
    today: getLocalDateInfo(now),
    yesterday: getLocalDateInfo(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)),
    todayMidnight,
  };
  const sendProgress = (payload) => {
    try {
      if (event && event.sender && !event.sender.isDestroyed()) {
        event.sender.send("download-progress", payload);
      }
    } catch (_) {
      // Abaikan jika window sudah ditutup
    }
  };

  const unitResults = [];
  const totalUnits = accessCheck.units.length;

  for (let i = 0; i < totalUnits; i++) {
    const unit = accessCheck.units[i];
    const res = await downloadSingleElixsUnit(unit, dates, sendProgress, i + 1, totalUnits);
    unitResults.push(res);
  }

  appendHistory(now, unitResults.map(historyRow));
  const successCount = unitResults.filter((r) => r.success).length;
  const failedNames = unitResults.filter((r) => !r.success).map((r) => r.unitName);
  if (failedNames.length > 0) {
    notify(
      `❌ ElectroLogIXS: ${failedNames.length} dari ${totalUnits} unit gagal diunduh`,
      `${failedNames.join(", ")} — periksa kabel LAN / perangkat. Dicoba lagi otomatis pada jadwal berikutnya.`
    );
  }

  return {
    success: successCount > 0,
    allSucceeded: successCount === totalUnits,
    successCount,
    totalUnits,
    authorized: true,
    pcIps: accessCheck.pcIps,
    ipSource: accessCheck.source,
    folderName: dates.today.folderName,
    unitResults,
    retention,
  };
}

// === BUAT JENDELA ===
// Mica (Windows 11 22H2+, build 22621): latar jendela mengambil warna wallpaper. Di Windows 10 diabaikan -> latar solid.
const SUPPORTS_MICA = process.platform === "win32" && Number(os.release().split(".")[2]) >= 22621;
const SPLASH_MIN_MS = 1200; // splash tampil minimal 1,2 detik agar tidak sekadar berkedip
let mainWindow = null;

function createWindow() {
  nativeTheme.themeSource = "dark"; // Mica & bingkai jendela tetap gelap walau Windows memakai tema terang
  const startedAt = Date.now();

  const splash = new BrowserWindow({
    width: 440,
    height: 280,
    frame: false,
    transparent: true,
    resizable: false,
    skipTaskbar: true,
    show: false,
  });
  splash.loadFile("splash.html", { query: { v: app.getVersion() } });
  splash.once("ready-to-show", () => splash.show());

  // show: false + ready-to-show = tidak ada kilatan putih sebelum halaman gelap selesai digambar
  mainWindow = new BrowserWindow({
    width: 920,
    height: 720,
    show: false,
    ...(SUPPORTS_MICA ? { backgroundMaterial: "mica" } : { backgroundColor: "#15191e" }),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false, // jadwal download per jam tetap tepat walau jendela diminimalkan
    },
  });
  // Tanpa menu bawaan Electron (Reload / Force Reload / Toggle Developer Tools) — tidak untuk operator
  mainWindow.removeMenu();
  mainWindow.loadFile("status.html", { query: { material: SUPPORTS_MICA ? "1" : "0" } });
  mainWindow.once("ready-to-show", () => {
    setTimeout(() => {
      mainWindow.show();
      if (!splash.isDestroyed()) splash.destroy();
    }, Math.max(0, SPLASH_MIN_MS - (Date.now() - startedAt)));
  });
}

// === APP ===
// Satu instance saja: instance kedua akan login ke ELIXS yang sama dan menendang sesi instance pertama
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
  app.whenReady().then(createWindow);
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
