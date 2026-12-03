const fs = require("fs");
const path = require("path");

const RETENTION_DAYS = 90;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Retensi otomatis: menghapus folder tanggal (YYYY-MM-DD) yang lebih tua dari N hari di Desktop\Logs */
class LogRetention {
  #logsRoot;
  #days;

  /** @param {{ logsRoot: () => string, days?: number }} deps logsRoot dibaca saat dipakai, bukan saat dibuat */
  constructor({ logsRoot, days = RETENTION_DAYS }) {
    this.#logsRoot = logsRoot;
    this.#days = days;
  }

  /** @returns {{ retentionDays: number, deletedFolders: string[], errors: { folder: string, error: string }[] }} */
  cleanup(referenceDate = new Date()) {
    const retentionDays = this.#days;
    const logsRootDir = this.#logsRoot();
    const deletedFolders = [];
    const errors = [];

    if (!fs.existsSync(logsRootDir)) {
      return { retentionDays, deletedFolders, errors };
    }

    const todayMidnight = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());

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

      // Tanggal mustahil (mis. 2026-02-31) bukan folder log
      if (folderDate.getFullYear() !== year || folderDate.getMonth() !== month - 1 || folderDate.getDate() !== day) {
        continue;
      }

      const ageDays = Math.round((todayMidnight.getTime() - folderDate.getTime()) / MS_PER_DAY);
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
}

module.exports = { LogRetention, RETENTION_DAYS };
