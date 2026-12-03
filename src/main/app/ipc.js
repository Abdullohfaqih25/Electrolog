// Seluruh kanal IPC jendela <-> main process. Daftar fungsi yang boleh dipanggil jendela ada di preload.js.
// Dipanggil SEKALI per proses (ipcMain.handle melempar error bila kanal didaftarkan dua kali).

// Dibuka otomatis dari Startup (--autostart, lihat installer.nsh): switch & ELIXS bisa sedang ikut menyala bersama PC
// (mis. setelah listrik padam). Bukan uptime Windows: Fast Startup tidak me-reset uptime saat PC dinyalakan.
// ponytail: tunda tetap 5 menit; naikkan bila ELIXS di lapangan butuh waktu boot lebih lama.
const AUTOSTART_DELAY_MS = 5 * 60 * 1000;

/**
 * @param {Electron.IpcMain} ipcMain
 * @param {ReturnType<import("./services").createServices>} services
 */
function registerIpc(ipcMain, { argv, configStore, access, retention, downloads, version }) {
  // Informasi versi & konfirmasi notifikasi update offline
  ipcMain.handle("get-version-info", async () => version.info(true));
  ipcMain.handle("acknowledge-update", async () => {
    try {
      return version.acknowledge();
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  // Status konfigurasi Dual-LAN & Multi-ELIXS (read-only)
  ipcMain.handle("get-ip-config", async () => {
    const cleaned = retention.cleanup();
    return { ...(await access.resolve()), retention: cleaned };
  });

  // argv dibaca saat dipanggil (bukan saat aplikasi mulai)
  ipcMain.handle("get-first-run-delay", () => (argv.includes("--autostart") ? AUTOSTART_DELAY_MS : 0));

  // Isi config.ini dibaca ulang tiap siklus download, jadi perubahan berlaku tanpa restart
  ipcMain.handle("read-config", () => configStore.read());
  ipcMain.handle("save-config", (_event, content) => configStore.save(content));

  ipcMain.handle("start-download", (event) =>
    downloads.start((payload) => {
      try {
        if (event && event.sender && !event.sender.isDestroyed()) {
          event.sender.send("download-progress", payload);
        }
      } catch (_) {
        // Abaikan jika window sudah ditutup
      }
    })
  );
}

module.exports = { registerIpc };
