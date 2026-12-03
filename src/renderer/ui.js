// Helper DOM bersama jendela utama. Semua file src/renderer/*.js adalah script biasa (bukan module) yang dimuat
// berurutan oleh status.html dan berbagi lingkup global: file ini dimuat pertama.

const $ = (id) => document.getElementById(id);

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const clock = (d = new Date()) => d.toTimeString().slice(0, 8);

/** Banner status (ikon, judul, baris progres, bar persen) dan log aktivitas di bawah tabel */
class StatusPanel {
  /** @param {"idle"|"run"|"ok"|"warn"|"fail"} level */
  set(level, title, detail = "") {
    $("statusBanner").dataset.level = level;
    document.body.dataset.state = level;
    $("statusIcon").innerHTML = level === "run" ? '<div class="spinner"></div>' : { ok: "✓", warn: "!", fail: "✕" }[level] || "…";
    $("statusTitle").textContent = title;
    $("progressText").textContent = detail;
    this.setPercent(undefined);
  }

  setPercent(percent) {
    $("progressBar").hidden = percent === undefined || percent === null;
    $("progressFill").style.width = `${percent || 0}%`;
  }

  // Baris progres + bar selalu menampilkan posisi terbaru; log aktivitas hanya per langkah (bukan per halaman)
  progress(p) {
    if (!p || !p.message) return;
    $("progressText").textContent = p.message;
    this.setPercent(p.percent);
    if (!p.live) this.log(p.message);
  }

  log(text) {
    const log = $("activityLog");
    const prev = log.querySelector(".last");
    if (prev) prev.classList.remove("last");
    const line = document.createElement("div");
    line.className = "last";
    line.textContent = `${clock()}  ${text}`;
    log.appendChild(line);
    log.scrollTop = log.scrollHeight;
  }

  clearLog() {
    $("activityLog").innerHTML = "";
  }
}
