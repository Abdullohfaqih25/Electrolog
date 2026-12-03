/**
 * Siklus download dari sisi jendela: tombol "Download Sekarang", jadwal otomatis tiap jam,
 * tunda download pertama saat dibuka dari Startup, dan download ulang setelah config berubah.
 * Hanya satu download per jendela; main process juga menggabungkan permintaan yang bertabrakan.
 */
class DownloadController {
  static AUTO_DOWNLOAD_MS = 60 * 60 * 1000; // download otomatis tiap 1 jam selama aplikasi terbuka

  #bridge;
  #status;
  #sidebar;
  #results;
  #retention;
  #running = false;
  #timer = null;
  #rerun = false; // config disimpan saat download berjalan: ulangi begitu download itu selesai

  /**
   * @param {{ bridge: object, status: StatusPanel, sidebar: SidebarView, results: ResultsView, retention: RetentionView }} deps
   */
  constructor({ bridge, status, sidebar, results, retention }) {
    this.#bridge = bridge;
    this.#status = status;
    this.#sidebar = sidebar;
    this.#results = results;
    this.#retention = retention;
  }

  bind() {
    $("reloadBtn").addEventListener("click", () => this.run());
  }

  #schedule(ms) {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.run(), ms);
  }

  async run() {
    if (this.#running) return; // download lain sedang berjalan; finally-nya yang menjadwalkan run berikutnya
    this.#running = true;
    const bridge = this.#bridge;
    const status = this.#status;
    const reloadBtn = $("reloadBtn");
    reloadBtn.disabled = true;
    status.clearLog();
    status.set("run", "Sedang mengunduh log…", "Memvalidasi config.ini & kartu jaringan PC…");
    status.log("Mulai: validasi config.ini & kartu jaringan PC");

    let unsubscribeProgress = null;
    try {
      unsubscribeProgress = bridge.onDownloadProgress((p) => status.progress(p));

      const ipConfig = await bridge.getIpConfig();
      this.#retention.record(ipConfig.retention);
      this.#sidebar.render(ipConfig);

      // Tetap panggil startDownload walau validasi gagal: main process yang menampilkan notifikasi OS
      const result = await bridge.startDownload();
      this.#retention.record(result.retention);

      if (!result.authorized) {
        status.set("fail", "Validasi gagal — download tidak dijalankan", result.error);
        status.log(`Validasi gagal: ${result.error.split("\n")[0]}`);
        this.#results.showNoDownload();
        return;
      }

      this.#sidebar.render(ipConfig, result.unitResults);
      this.#results.render(result);
      status.set(...ResultsView.summarize(result));
      status.log(`Selesai: ${result.successCount} dari ${result.totalUnits} unit berhasil`);
    } catch (error) {
      status.set("fail", "Error aplikasi", error.message || String(error));
      status.log(`Error: ${error.message || error}`);
    } finally {
      if (unsubscribeProgress) unsubscribeProgress();
      this.#running = false;
      reloadBtn.disabled = false;
      this.#retention.render();
      this.#schedule(this.#rerun ? 0 : DownloadController.AUTO_DOWNLOAD_MS);
      this.#rerun = false;
      $("nextRunText").textContent = `Download otomatis berikutnya: ${clock(new Date(Date.now() + DownloadController.AUTO_DOWNLOAD_MS)).slice(0, 5)} WIB`;
    }
  }

  // Konfigurasi baru langsung dipakai. Download yang sedang berjalan masih memakai config lama,
  // jadi segarkan panel sekarang dan ulangi download begitu yang berjalan itu selesai.
  async configChanged() {
    if (!this.#running) {
      this.run(); // tidak ditunggu: tombol Simpan editor tidak ikut terkunci selama download
      return;
    }
    this.#rerun = true;
    this.#sidebar.render(await this.#bridge.getIpConfig());
  }

  // Terbuka otomatis saat login Windows: tunggu jaringan & ELIXS siap, daripada gagal ("Akses Ditolak") lalu menunggu 1 jam.
  // Tombol Download Sekarang tetap bisa memulai lebih awal (finally-nya membatalkan timer ini).
  startFirstRun() {
    this.#bridge.getFirstRunDelay().then((wait) => {
      if (!wait) return this.run();
      const at = clock(new Date(Date.now() + wait)).slice(0, 5);
      this.#status.set("idle", "Menunggu jaringan siap…", `Aplikasi terbuka otomatis setelah login Windows. Download pertama dimulai otomatis pukul ${at} WIB.`);
      $("nextRunText").textContent = `Download otomatis berikutnya: ${at} WIB`;
      this.#schedule(wait);
      // Panel kiri diisi selama menunggu. "Validasi gagal" belum final di sini: jaringan mungkin belum siap.
      this.#bridge.getIpConfig().then((cfg) => {
        this.#retention.record(cfg.retention);
        this.#retention.render();
        this.#sidebar.render(cfg);
        if (!cfg.authorized) this.#sidebar.showWaitingForNetwork();
      }, () => {});
    }, () => this.run());
  }
}
