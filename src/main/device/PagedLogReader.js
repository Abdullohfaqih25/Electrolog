const fs = require("fs");
const path = require("path");
const { isRedirectedToLoginPage, MAX_RELOGIN_ATTEMPTS } = require("./ElixsSession");
const { STEP_LABELS, stepText, percentOf } = require("./progress");

// Halaman diagnostik perangkat per jenis log
const LOG_PAGES = {
  system: { path: "/diagnostics_system_log.html", kind: "errlog" },
  config: { path: "/diagnostics_configuration_log.html", kind: "usrlog" },
  data: { path: "/diagnostics_data_log.html", kind: "reclog" },
};

// ponytail: batas pengaman bila perangkat tak pernah mengulang halaman terakhir; naikkan jika log per hari > 1000 halaman
const MAX_PAGES = 1000;
// Awal entri log perangkat: "MM-DD-YY HH:MM..." (nama variabel seperti "10-20-30    =T" bukan awal entri)
const LOG_ENTRY_START = /^\d\d-\d\d-\d\d \d\d:\d\d/;

function decodeHtmlEntities(text) {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

function countPrefixedLines(filePath, prefix) {
  try {
    return fs.readFileSync(filePath, "utf8").split("\n").filter((l) => l.startsWith(prefix)).length;
  } catch (_) {
    return 0;
  }
}

/**
 * Membaca System / Config / Data Log dari halaman web perangkat (berhalaman, "Page X of Y"),
 * menyaring entri per tanggal, lalu menyimpannya ke file <type>.log (dengan proteksi Session Kick).
 */
class PagedLogReader {
  #session;
  #report;

  /**
   * @param {import("./ElixsSession").ElixsSession} session
   * @param {import("./progress").Report} [report]
   */
  constructor(session, report = () => {}) {
    this.#session = session;
    this.#report = report;
  }

  /**
   * @param {"system"|"config"|"data"} type
   * @param {{ prefix: string, dir: string }[]} targets elemen pertama = hari ini ("MM-DD-YY"), opsional kedua = kemarin
   * @returns {Promise<{ file: string, count: number }>} file hari ini + jumlah entri log di dalamnya
   */
  async read(type, targets) {
    const session = this.#session;
    const report = this.#report;
    const step = stepText(type, "membaca");
    report(`${step}…`);
    const http = session.client(10000);
    const { path: p, kind } = LOG_PAGES[type];

    let page = 1;
    let reloginAttempts = 0;
    let lastBody = "";
    let repeated = false;
    const collected = targets.map(() => ({ text: "", count: 0 }));

    while (page <= MAX_PAGES) {
      const url = `${p}?kind=${kind}&page=${page}`;
      const res = await session.get(http, url);
      const html = String(res.data ?? "");

      // Jika sesi terlempar ke login.html di halaman ke-1 maupun halaman ke-2 dst., JANGAN break diam-diam!
      if (isRedirectedToLoginPage(res, html)) {
        reloginAttempts++;
        if (reloginAttempts > MAX_RELOGIN_ATTEMPTS) {
          throw new Error(
            `Sesi login terputus berulang kali pada ${type}.log halaman ${page} ` +
              `(terlempar ke login.html — kemungkinan perangkat sedang diakses PC/pengguna lain secara bersamaan). ` +
              `Penyimpanan ${type}.log dibatalkan agar data log tidak terpotong.`
          );
        }

        const warnMsg = `Sesi terputus pada ${type}.log halaman ${page}, mencoba login ulang (${reloginAttempts}/${MAX_RELOGIN_ATTEMPTS})...`;
        console.warn(`⚠️ ${warnMsg}`);
        report(`⚠️ ${warnMsg}`);

        await session.relogin(
          `Sesi sempat terputus pada ${type}.log (halaman ${page}), namun berhasil login ulang otomatis dan data tetap utuh.`
        );
        // Ulangi halaman (page) yang sama tanpa menaikkan nomor page agar tidak ada halaman terlewat
        continue;
      }

      // Nomor halaman dari perangkat ("Page 12 of 92"); bila tidak ada, cukup nomor halaman tanpa persen
      const of = html.match(/Page\s+(\d+)\s+of\s+(\d+)/i);
      const pct = of ? percentOf(Number(of[1]), Number(of[2])) : undefined;
      report(of ? `${step} — halaman ${of[1]} dari ${of[2]} (${pct}%)` : `${step} — halaman ${page}`, pct, true);

      const match = html.match(/<pre[^>]*>([\s\S]*?)<\/pre>/i);
      if (!match) break;
      const logText = decodeHtmlEntities(match[1].trim().replace(/<[^>]+>/g, ""));
      if (!logText) break;

      const lines = logText.split(/\r?\n/);
      // Isi halaman tanpa teks pembukanya ("Page 12 of 92" ikut berubah bila nomor halaman bergeser)
      const body = lines.slice(Math.max(lines.findIndex((line) => LOG_ENTRY_START.test(line)), 0)).join("\n");
      if (body === lastBody) {
        // Isi sama dengan halaman sebelumnya: akhir log (perangkat mengulang halaman terakhir), atau entri baru membuka
        // halaman baru di tengah download sehingga semua halaman lama bergeser satu nomor.
        // Lewati satu kali agar download tidak terpotong; dua kali berturut-turut = benar-benar akhir log.
        if (repeated) break;
        repeated = true;
        page++;
        continue;
      }
      repeated = false;

      // Satu entri = baris berawalan tanggal + baris lanjutannya (Data Log: nilai variabel "S4-IND =T" di bawah judul entri).
      // Baris lanjutan ikut tanggal entrinya; teks sebelum entri pertama di tiap halaman ("Page 1 of 92") dibuang.
      targets.forEach((t, i) => {
        const kept = [];
        let keep = false;
        let entries = 0;
        for (const line of lines) {
          if (LOG_ENTRY_START.test(line)) {
            keep = line.startsWith(t.prefix);
            if (keep) entries++;
          }
          if (keep) kept.push(line);
        }
        if (entries > 0) {
          // CRLF seperti file hasil tombol Download di web perangkat (terbaca rapi di Notepad Windows versi lama)
          collected[i].text += `\r\n--- Page ${page} ---\r\n${kept.join("\r\n").trimEnd()}\r\n`;
          collected[i].count += entries;
        }
      });
      lastBody = body;
      page++;
    }

    const saved = targets.map((t, i) => {
      const filePath = path.join(t.dir, `${type}.log`);
      const savedCount = countPrefixedLines(filePath, t.prefix);
      // Download tiap jam menimpa file: jangan sampai isi perangkat yang lebih pendek (reset/rotasi) menghapus log tersimpan
      if (collected[i].count < savedCount) {
        session.warnings.push(
          `${type}.log (${t.prefix}): perangkat hanya mengirim ${collected[i].count} baris, lebih sedikit dari ` +
            `${savedCount} baris yang sudah tersimpan — file lama dipertahankan.`
        );
        const now = new Date();
        fs.utimesSync(filePath, now, now); // tandai sudah dicek agar file kemarin tidak dicoba ulang tiap jam
        return { file: filePath, count: savedCount };
      }
      fs.mkdirSync(t.dir, { recursive: true });
      fs.writeFileSync(filePath, collected[i].text || "Tidak ada log baru hari ini.\r\n", "utf8");
      console.log(`✅ ${type} log saved:`, filePath);
      return { file: filePath, count: collected[i].count };
    });

    report(`${STEP_LABELS[type]} tersimpan (${saved[0].count} baris)`);
    return saved[0];
  }
}

module.exports = { PagedLogReader, decodeHtmlEntities, LOG_ENTRY_START };
