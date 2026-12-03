const { DownloadHistory } = require("../storage/DownloadHistory");
const { downloadDates } = require("../storage/dates");

/**
 * Satu siklus download seluruh unit ELIXS (1 s.d. 3 unit), berurutan.
 * Jadwal per jam, klik manual, dan Ctrl+R yang bertabrakan ikut menunggu proses yang sama:
 * dua proses paralel = dua login ke perangkat yang sama = saling menendang sesi.
 */
class DownloadService {
  #access;
  #retention;
  #history;
  #unitDownloader;
  #notify;
  /** @type {Promise<object> | null} */
  #active = null;

  /**
   * @param {{
   *   access: import("../config/AccessResolver").AccessResolver,
   *   retention: import("../storage/LogRetention").LogRetention,
   *   history: DownloadHistory,
   *   unitDownloader: import("./UnitDownloader").UnitDownloader,
   *   notify: (title: string, body: string) => void,
   * }} deps
   */
  constructor({ access, retention, history, unitDownloader, notify }) {
    this.#access = access;
    this.#retention = retention;
    this.#history = history;
    this.#unitDownloader = unitDownloader;
    this.#notify = notify;
  }

  /**
   * Mulai download, atau ikut menunggu download yang sedang berjalan (single-flight).
   * @param {(payload: { message: string, percent?: number, live: boolean }) => void} sendProgress
   */
  start(sendProgress = () => {}) {
    if (!this.#active) {
      this.#active = this.#run(sendProgress).finally(() => {
        this.#active = null;
      });
    }
    return this.#active;
  }

  async #run(sendProgress) {
    const now = new Date();
    const retention = this.#retention.cleanup(now);
    const accessCheck = await this.#access.resolve();

    if (!accessCheck.authorized) {
      this.#notify("⛔ ElectroLogIXS: Download log gagal", accessCheck.error.split("\n")[0]);
      this.#history.append(now, [DownloadHistory.deniedRow(accessCheck.error)]);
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

    const dates = downloadDates(now);
    const unitResults = [];
    const totalUnits = accessCheck.units.length;

    for (let i = 0; i < totalUnits; i++) {
      const unit = accessCheck.units[i];
      // live = hanya memperbarui baris progres (per halaman / per KB), tidak masuk log aktivitas
      const report = (message, percent, live = false) =>
        sendProgress({ message: `[${i + 1}/${totalUnits}] ${unit.name} · ${message}`, percent, live });
      unitResults.push(await this.#unitDownloader.download(unit, dates, report));
    }

    this.#history.append(now, unitResults.map(DownloadHistory.rowFor));
    const successCount = unitResults.filter((r) => r.success).length;
    const failedNames = unitResults.filter((r) => !r.success).map((r) => r.unitName);
    if (failedNames.length > 0) {
      this.#notify(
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
}

module.exports = { DownloadService };
