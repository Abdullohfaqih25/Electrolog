const fs = require("fs");
const path = require("path");
const { ElixsSession } = require("../device/ElixsSession");
const { PagedLogReader } = require("../device/PagedLogReader");
const { GdaDownloader } = require("../device/GdaDownloader");

// File log kemarin yang terakhir ditulis sebelum tengah malam belum memuat jam-jam terakhirnya
function wasWrittenBefore(filePath, date) {
  try {
    return fs.statSync(filePath).mtimeMs < date.getTime();
  } catch (_) {
    return false;
  }
}

/**
 * Download satu unit ELIXS: System -> Config -> Data Log -> GDA, dengan failover otomatis antar rute (LAN 1 -> LAN 2).
 * Hasilnya objek biasa (aman dikirim lewat IPC ke jendela).
 */
class UnitDownloader {
  #network;
  #logsRoot;

  /** @param {{ network: import("../network/Network").Network, logsRoot: () => string }} deps */
  constructor({ network, logsRoot }) {
    this.#network = network;
    this.#logsRoot = logsRoot;
  }

  /**
   * @param {object} unit unit hasil AccessResolver.resolve() (dengan candidateRoutes)
   * @param {ReturnType<import("../storage/dates").downloadDates>} dates
   * @param {import("../device/progress").Report} report
   */
  async download(unit, dates, report) {
    const logsRoot = this.#logsRoot();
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

    for (const route of unit.candidateRoutes) {
      const baseUrl = `http://${route.elixsHostPort}`;
      const via = `${route.slotLabel} (${route.pcIp} → ${route.elixsHostPort})`;
      report(`Menghubungi melalui ${via}…`);

      try {
        const session = await ElixsSession.open(this.#network, baseUrl, route.pcIp);
        report(`Terhubung melalui ${via}`);

        const reader = new PagedLogReader(session, report);
        const files = {};
        const lineCounts = {};
        for (const type of ["system", "config", "data"]) {
          const saved = await reader.read(type, targetsFor(type));
          files[type] = saved.file;
          lineCounts[type] = saved.count;
        }
        // GDA paling akhir: transfer file besar bisa membuat web perangkat tidak aktif beberapa menit
        Object.assign(lineCounts, await new GdaDownloader(session, report).downloadAll(unitLogsDir));

        return {
          unitName: unit.name,
          folderTag: unit.folderTag,
          success: true,
          // Memakai LAN 2 bukan peringatan; jalur yang dipakai tampil di kolom Jalur. Hanya bila LAN 1 dicoba lalu gagal,
          // alasannya dicatat di riwayat CSV.
          failoverNote: attemptErrors.length > 0 ? `Jalur utama gagal (${attemptErrors[0]})` : null,
          sessionWarnings: session.warnings,
          routeUsed: route,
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
}

module.exports = { UnitDownloader };
