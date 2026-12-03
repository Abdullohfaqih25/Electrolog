const fs = require("fs");
const path = require("path");
const { getLocalDateInfo } = require("../storage/dates");

const VERSION_STATE_FILENAME = "version-state.json";

/**
 * Versi aktif, changelog, dan status "sudah dibaca" notifikasi pembaruan (offline, tanpa server).
 * Buat SATU instance per proses: toast OS hanya sekali per sesi aplikasi.
 */
class VersionService {
  #app;
  #appRoot;
  #notify;
  #toastShown = false;

  /** @param {{ app: Electron.App, appRoot: string, notify: (title: string, body: string) => void }} deps */
  constructor({ app, appRoot, notify }) {
    this.#app = app;
    this.#appRoot = appRoot;
    this.#notify = notify;
  }

  get #statePath() {
    return path.join(this.#app.getPath("userData"), VERSION_STATE_FILENAME);
  }

  // Dibaca ulang tiap kali (tanpa cache): changelog.json ikut paket aplikasi
  #releases() {
    try {
      const changelogPath = path.join(this.#appRoot, "changelog.json");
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

  #readState() {
    try {
      if (fs.existsSync(this.#statePath)) {
        return JSON.parse(fs.readFileSync(this.#statePath, "utf8"));
      }
    } catch (_) {}
    return null;
  }

  /** @param {boolean} [triggerOsToast] tampilkan toast Windows (sekali per sesi) bila ada versi baru yang belum dibaca */
  info(triggerOsToast = true) {
    const currentVersion = this.#app.getVersion();
    const releases = this.#releases();
    const currentRelease =
      releases.find((r) => r.version === currentVersion) || {
        version: currentVersion,
        date: getLocalDateInfo().folderName,
        title: `Pembaruan Aplikasi v${currentVersion}`,
        changes: [`Aplikasi telah diperbarui ke versi v${currentVersion}.`],
      };

    // Tanpa version-state.json = instalasi baru (belum ada versi lama yang pernah terpasang di lapangan)
    const savedState = this.#readState();
    const ackedVersion = savedState ? savedState.acknowledgedVersion : null;
    const showUpdateNotification = ackedVersion !== currentVersion;
    const previousVersion =
      ackedVersion && ackedVersion !== currentVersion ? ackedVersion : (savedState && savedState.previousVersion) || null;

    if (showUpdateNotification && triggerOsToast && !this.#toastShown) {
      this.#toastShown = true;
      this.#notify(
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

  /** Operator menutup banner pembaruan: versi ini tidak diumumkan lagi */
  acknowledge() {
    const currentVersion = this.#app.getVersion();
    const prevInfo = this.info(false);
    fs.mkdirSync(this.#app.getPath("userData"), { recursive: true });

    const newState = {
      acknowledgedVersion: currentVersion,
      previousVersion: prevInfo.previousVersion,
      acknowledgedAt: new Date().toISOString(),
    };

    fs.writeFileSync(this.#statePath, JSON.stringify(newState, null, 2), "utf8");
    return { success: true, currentVersion };
  }
}

module.exports = { VersionService };
