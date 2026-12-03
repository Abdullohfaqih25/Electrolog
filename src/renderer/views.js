// Tampilan data (tanpa logika download): versi & changelog, panel kiri, tabel hasil, retensi.

// Tingkat status satu unit: memakai LAN 2 bukan peringatan, hanya catatan sesi (login ulang, file dipertahankan, GDA gagal)
function unitLevel(r) {
  if (!r) return "";
  if (!r.success) return "fail";
  return r.sessionWarnings.length > 0 ? "warn" : "ok";
}

/** Badge versi, banner "aplikasi diperbarui", dan modal riwayat versi */
class VersionView {
  #bridge;
  #info = null;

  constructor(bridge) {
    this.#bridge = bridge;
  }

  bind() {
    const modal = $("changelogModal");
    $("versionBadgeBtn").addEventListener("click", () => this.openChangelog());
    $("openChangelogFromBannerBtn").addEventListener("click", () => this.openChangelog());
    $("closeChangelogBtn").addEventListener("click", () => {
      modal.style.display = "none";
    });
    modal.addEventListener("click", (e) => {
      if (e.target === modal) modal.style.display = "none";
    });
    $("ackUpdateBtn").addEventListener("click", async () => {
      try {
        await this.#bridge.acknowledgeUpdate();
      } catch (_) {}
      $("updateBanner").style.display = "none";
    });
  }

  async load() {
    try {
      const vInfo = await this.#bridge.getVersionInfo();
      this.#info = vInfo;
      $("versionBadgeBtn").textContent = `v${vInfo.currentVersion} · Riwayat Versi`;
      document.title = `ElectroLogIXS Logger v${vInfo.currentVersion}`;

      if (vInfo.showUpdateNotification && vInfo.currentRelease) {
        $("updateBannerTitle").textContent = vInfo.previousVersion
          ? `Aplikasi berhasil diperbarui ke v${vInfo.currentVersion}`
          : `ElectroLogIXS Logger v${vInfo.currentVersion} aktif`;
        $("updateTransitionPill").textContent = vInfo.previousVersion
          ? `v${vInfo.previousVersion} → v${vInfo.currentVersion}`
          : `Rilis v${vInfo.currentVersion}`;
        $("updateBannerSub").textContent = `${vInfo.currentRelease.title || ""} (${vInfo.currentRelease.date || ""})`;
        $("updateChangesList").innerHTML = (vInfo.currentRelease.changes || [])
          .map((item) => `<li>${escapeHtml(item)}</li>`)
          .join("");
        $("updateBanner").style.display = "block";
      }
    } catch (err) {
      console.warn("Gagal memuat info versi:", err);
    }
  }

  openChangelog() {
    const info = this.#info;
    if (!info) return;
    const currentVer = info.currentVersion;
    const releases = info.releases.length > 0 ? info.releases : [info.currentRelease];

    $("changelogModalBody").innerHTML = releases
      .map((rel) => {
        const isCurrent = rel.version === currentVer;
        const items = (rel.changes || []).map((c) => `<li>${escapeHtml(c)}</li>`).join("");
        return (
          `<div class="release ${isCurrent ? "current" : ""}">` +
          `<div class="release-head">` +
          `<span class="release-ver">v${escapeHtml(rel.version)}${isCurrent ? " (aktif)" : ""} — ${escapeHtml(rel.title || "")}</span>` +
          `<span class="release-date">${escapeHtml(rel.date || "-")}</span>` +
          `</div>` +
          `<ul class="changes">${items}</ul>` +
          `</div>`
        );
      })
      .join("");

    $("changelogModal").style.display = "flex";
  }
}

/** Panel kiri (PC stasiun, unit ELIXS, status config) dan ringkasan di header */
class SidebarView {
  render(info, unitResults = []) {
    const pcIps = info.pcIps || [];
    const units = info.units || [];

    $("pcList").innerHTML = pcIps.length
      ? pcIps
          .map(
            (p) =>
              `<li><span class="dot ${p.active ? "ok" : ""}"></span><div>` +
              `<div class="name">${p.slot === "IP1" ? "LAN 1 (Utama)" : "LAN 2 (Cadangan)"}</div>` +
              `<div class="sub">${escapeHtml(p.ip)} · ${p.active ? "aktif" : "tidak aktif"}</div></div></li>`
          )
          .join("")
      : `<li class="empty">Belum diatur</li>`;

    $("unitList").innerHTML = units.length
      ? units
          .map((u) => {
            const level = unitLevel(unitResults.find((r) => r.unitName === u.name));
            const eps = (u.endpoints || [])
              .map((e) => `<div class="sub">${e.slotKey === "ip1" ? "LAN 1" : "LAN 2"}: ${escapeHtml(e.hostPort)}</div>`)
              .join("");
            return `<li><span class="dot ${level}"></span><div><div class="name">${escapeHtml(u.name)}</div>${eps}</div></li>`;
          })
          .join("")
      : `<li class="empty">Belum ada unit</li>`;

    $("authBadge").textContent = info.authorized ? `✓ Terverifikasi (${units.length} unit)` : "✕ Validasi gagal";
    $("authBadge").className = `pill ${info.authorized ? "ok" : "fail"}`;

    const detected = (info.detectedLocalIps || []).join(", ") || "tidak ada IPv4 aktif";
    $("lockMeta").innerHTML =
      `<div class="sub-label">File config (read-only)</div><div class="path">${escapeHtml(info.source || info.ipSource || "-")}</div>` +
      `<div class="sub-label">IP kartu jaringan PC ini</div><div class="path">${escapeHtml(detected)}</div>`;

    $("hdrPc").textContent = pcIps.map((p) => p.ip).join(" / ") || "-";
    $("hdrUnits").textContent = String(units.length);
  }

  // Menunggu jaringan setelah login Windows: "Validasi gagal" belum final
  showWaitingForNetwork() {
    $("authBadge").textContent = "Menunggu jaringan…";
    $("authBadge").className = "pill";
  }
}

/** Tabel hasil download per unit */
class ResultsView {
  render(result) {
    $("folderText").textContent = `Desktop\\Logs\\${result.folderName}`;
    $("resultBody").innerHTML = result.unitResults
      .map((u) => {
        if (!u.success) {
          return (
            `<tr><td class="unit">${escapeHtml(u.unitName)}</td><td><span class="tag fail">GAGAL</span></td>` +
            `<td>-</td>` + `<td class="num">-</td>`.repeat(5) + `</tr>` +
            `<tr class="detail"><td></td><td colspan="7" class="note fail">${escapeHtml(u.error)}</td></tr>`
          );
        }
        const level = unitLevel(u);
        const label = level === "warn" ? "PERINGATAN" : "OK";
        const c = u.lineCounts || {};
        return (
          `<tr><td class="unit">${escapeHtml(u.unitName)}</td><td><span class="tag ${level}">${label}</span></td>` +
          `<td>${escapeHtml(u.routeUsed.slotLabel)}<div class="sub">${escapeHtml(u.routeUsed.pcIp)} → ${escapeHtml(u.routeUsed.elixsHostPort)}</div></td>` +
          ["system", "config", "data", "gda_vital", "gda_nonvital"].map((k) => `<td class="num">${c[k] ?? "-"}</td>`).join("") + `</tr>` +
          `<tr class="detail"><td></td><td colspan="7">` +
          u.sessionWarnings.map((n) => `<div class="note">${escapeHtml(n)}</div>`).join("") +
          `<div class="path">${escapeHtml(u.unitLogsDir)}\\ (${Object.keys(c).map((k) => `${k}.log`).join(" · ")})</div></td></tr>`
        );
      })
      .join("");
  }

  showNoDownload() {
    $("resultBody").innerHTML = `<tr><td colspan="8" class="empty">Tidak ada download. Perbaiki konfigurasi / jaringan terlebih dahulu.</td></tr>`;
  }

  /** @returns {[level: string, title: string, detail: string]} ringkasan untuk banner status */
  static summarize(result) {
    const total = result.totalUnits;
    const failed = result.unitResults.filter((u) => !u.success).map((u) => u.unitName);
    const warned = result.unitResults.filter((u) => unitLevel(u) === "warn").map((u) => u.unitName);
    const at = `Download terakhir ${clock()}`;
    if (failed.length === total) return ["fail", `Semua unit gagal diunduh (0/${total})`, `${at} — detail di tabel. Dicoba lagi otomatis pada jadwal berikutnya.`];
    if (failed.length > 0) return ["fail", `${failed.length} dari ${total} unit gagal: ${failed.join(", ")}`, `${at} — detail di tabel.`];
    if (warned.length > 0) return ["warn", `Semua unit berhasil (${total}/${total}), dengan peringatan`, `${at} — periksa catatan ${warned.join(", ")} di tabel.`];
    return ["ok", `Semua unit OK (${total}/${total})`, at];
  }
}

/** Teks retensi di status bar: folder lama yang dihapus selama sesi aplikasi ini */
class RetentionView {
  static DAYS = 90;
  #deleted = new Set();

  record(retention) {
    if (retention && Array.isArray(retention.deletedFolders)) {
      retention.deletedFolders.forEach((f) => this.#deleted.add(f));
    }
  }

  render() {
    const deleted = Array.from(this.#deleted);
    $("retentionText").textContent = deleted.length
      ? `Retensi ${RetentionView.DAYS} hari: ${deleted.length} folder lama dihapus (${deleted.join(", ")})`
      : `Retensi log lokal: ${RetentionView.DAYS} hari`;
  }
}
