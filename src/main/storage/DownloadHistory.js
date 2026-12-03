const fs = require("fs");
const path = require("path");
const { getLocalDateInfo } = require("./dates");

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

/**
 * Riwayat download: CSV per bulan di C:\ProgramData\ElectroLogIXS\riwayat (tidak ikut terhapus saat upgrade).
 */
class DownloadHistory {
  #env;

  /** @param {{ env?: NodeJS.ProcessEnv }} [deps] */
  constructor({ env = process.env } = {}) {
    this.#env = env;
  }

  /** Satu baris riwayat (tanpa kolom Waktu) dari hasil download satu unit */
  static rowFor(r) {
    if (!r.success) return [r.unitName, "GAGAL", "-", "-", "-", "-", "-", "-", r.error];
    const notes = [r.failoverNote, ...r.sessionWarnings].filter(Boolean).join(" | ");
    const { routeUsed: route, lineCounts: c } = r;
    return [r.unitName, "BERHASIL", route.slotLabel, route.pcIp, route.elixsHostPort, c.system, c.config, c.data, notes];
  }

  /** Baris akses ditolak (config / kartu jaringan tidak cocok) */
  static deniedRow(error) {
    return ["-", "DITOLAK", "-", "-", "-", "-", "-", "-", error];
  }

  append(now, rows) {
    try {
      const dir = path.join(this.#env.ProgramData, "ElectroLogIXS", "riwayat");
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
}

module.exports = { DownloadHistory };
