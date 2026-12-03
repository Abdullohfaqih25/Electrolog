// Fungsi murni config.ini: baca, gabung (migrasi installer), dan validasi. Satu-satunya I/O: smartMigrateConfigIni.
const fs = require("fs");
const { parseIpv4 } = require("../network/ipv4");

const CONFIG_FILENAME = "config.ini";
const MAX_ELIXS_UNITS = 3;

// === Baca nilai mentah [PC] & [ELIXS1..3] dari config.ini (dipakai runtime & migrasi installer) ===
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

// === Gabungkan nilai IP lama Admin ke dalam struktur template config.ini terbaru ===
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

// Dipanggil installer NSIS (--migrate-config): config.ini lama Admin -> template versi baru
function smartMigrateConfigIni(oldConfigPath, targetConfigPath) {
  if (!oldConfigPath || !targetConfigPath) return;
  if (!fs.existsSync(oldConfigPath) || !fs.existsSync(targetConfigPath)) return;

  const oldContent = fs.readFileSync(oldConfigPath, "utf8");
  const newTemplateContent = fs.readFileSync(targetConfigPath, "utf8");
  const merged = buildSmartMergedConfigIni(newTemplateContent, oldContent);
  fs.writeFileSync(targetConfigPath, merged, "utf8");
}

function sanitizeFolderName(name) {
  return String(name || "ELIXS")
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
    .replace(/\s+/g, "_");
}

/**
 * Parse & validasi config.ini: [PC] (1-2 IP) dan [ELIXS1]..[ELIXS3] (masing-masing 1-2 IP).
 * @returns {{ valid: false, reason: string } | { valid: true, pcIps: object[], units: object[] }}
 */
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

module.exports = {
  CONFIG_FILENAME,
  MAX_ELIXS_UNITS,
  readRawIni,
  buildSmartMergedConfigIni,
  smartMigrateConfigIni,
  parseMultiConfigIni,
};
