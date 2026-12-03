/** Editor config.ini di dalam aplikasi (modal #cfgModal). */
class ConfigEditor {
  #bridge;
  #onSaved;

  /**
   * @param {object} bridge window.api dari preload.js
   * @param {() => Promise<void> | void} onSaved dipanggil setelah config tersimpan (config baru langsung dipakai)
   */
  constructor(bridge, onSaved) {
    this.#bridge = bridge;
    this.#onSaved = onSaved;
  }

  bind() {
    $("cfgCancelBtn").addEventListener("click", () => this.close());
    $("cfgSaveBtn").addEventListener("click", () => this.save());
    document.addEventListener("keydown", (e) => {
      if (e.key === "F6") {
        e.preventDefault();
        this.open();
      } else if (e.key === "Escape") {
        this.close();
      }
    });
  }

  get #isOpen() {
    return $("cfgModal").style.display === "flex";
  }

  async open() {
    if (this.#isOpen) return; // sudah terbuka: jangan timpa isi yang sedang diedit
    const cfg = await this.#bridge.readConfig();
    $("cfgPath").textContent = cfg.path;
    $("cfgText").value = cfg.content;
    $("cfgError").textContent = "";
    $("cfgModal").style.display = "flex";
    $("cfgText").focus();
  }

  close() {
    $("cfgModal").style.display = "none";
  }

  async save() {
    const saveBtn = $("cfgSaveBtn");
    saveBtn.disabled = true;
    $("cfgError").textContent = "";
    try {
      const result = await this.#bridge.saveConfig($("cfgText").value);
      if (!result.success) {
        $("cfgError").textContent = result.error;
        return;
      }
      this.close();
      await this.#onSaved();
    } catch (error) {
      $("cfgError").textContent = error.message || String(error);
    } finally {
      saveBtn.disabled = false;
    }
  }
}
