const fs = require("fs");
const path = require("path");
const { isRedirectedToLoginPage, MAX_RELOGIN_ATTEMPTS } = require("./ElixsSession");
const { STEP_LABELS, stepText, percentOf, kb } = require("./progress");

// Tombol Download di halaman GDA Data Logs hanya membuka file ini (GET biasa + cookie sesi); tidak ada tampilan HTML-nya.
// File disimpan utuh untuk software GDA. Isinya mencatat keadaan variabel di setiap kejadian Vital / Non-Vital Recorder.
const GDA_FILES = { gda_vital: "/IXS_Vital_GDA_Data.log", gda_nonvital: "/IXS_Non_Vital_GDA_Data.log" };

// Jumlah record bila file GDA utuh: tiap baris diakhiri checksum 2 digit hex (jumlah kode karakter mod 256)
// dan baris terakhir "END OF DATA". Selain itu null (unduhan terputus, halaman login, pesan error perangkat).
function countGdaRecords(text) {
  const lines = text.split(/\r?\n/).filter(Boolean);
  if (!/^END OF DATA[0-9A-F]{2}$/.test(lines[lines.length - 1] || "")) return null;
  let records = 0;
  for (const line of lines) {
    let sum = 0;
    for (let i = 0; i < line.length - 2; i++) sum += line.charCodeAt(i);
    if ((sum & 255).toString(16).toUpperCase().padStart(2, "0") !== line.slice(-2)) return null;
    if (/^\d{14}/.test(line)) records++;
  }
  return records;
}

const firstRecord = (text) => (text.match(/^\d{14}.*$/m) || [""])[0];

/**
 * Mengunduh GDA Vital & Non-Vital apa adanya (byte-per-byte). Gagal hanya menjadi peringatan:
 * System/Config/Data Log unit ini sudah tersimpan sebelumnya.
 */
class GdaDownloader {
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

  /** @returns {Promise<Record<string, number>>} jumlah record per file yang berhasil */
  async downloadAll(dir) {
    // ponytail: batas 2 menit tanpa data dari perangkat; naikkan bila GDA lapangan sangat besar dan perangkat lama menyiapkannya
    const http = this.#session.client(120000);
    const counts = {};
    for (const [name, url] of Object.entries(GDA_FILES)) {
      try {
        counts[name] = await this.#downloadOne(http, name, url, dir);
      } catch (err) {
        const msg = `${name}.log tidak diunduh (${err.message}); dicoba lagi pada jadwal berikutnya.`;
        this.#session.warnings.push(msg);
        this.#report(msg);
      }
    }
    return counts;
  }

  async #downloadOne(http, name, url, dir) {
    const session = this.#session;
    const report = this.#report;
    const step = stepText(name, "mengunduh");
    report(`${step}…`);
    // Persen hanya bila perangkat mengirim ukuran file (Content-Length); selain itu jumlah KB yang sudah diterima
    const onDownloadProgress = ({ loaded, total }) => {
      const pct = percentOf(loaded, total);
      report(`${step} — ${kb(loaded)}${pct === undefined ? "" : ` dari ${kb(total)} (${pct}%)`}`, pct, true);
    };

    let data;
    for (let attempt = 0; ; attempt++) {
      const res = await session.get(http, url, { responseType: "arraybuffer", onDownloadProgress });
      data = Buffer.from(res.data);
      if (!isRedirectedToLoginPage(res, data.toString("latin1"))) break;
      if (attempt === MAX_RELOGIN_ATTEMPTS) throw new Error("sesi login terputus berulang kali");
      await session.relogin(`Sesi sempat terputus pada ${name}.log, namun berhasil login ulang otomatis.`);
    }
    const text = data.toString("latin1");
    const records = countGdaRecords(text);
    if (records === null) throw new Error(`isi dari perangkat bukan file GDA utuh (${data.length} byte)`);

    const file = path.join(dir, `${name}.log`);
    const saved = fs.existsSync(file) ? fs.readFileSync(file, "latin1") : "";
    // Log GDA perangkat hanya bertambah sampai dihapus (mis. restart). Record pertama berbeda = log sudah dimulai ulang,
    // record lama hanya tinggal di file ini: simpan dengan nama lain (berapa pun jumlah record barunya), jangan ditimpa
    if (firstRecord(saved) && firstRecord(saved) !== firstRecord(text)) {
      const kept = path.join(dir, `${name}_lama_${new Date().toTimeString().slice(0, 8).replace(/:/g, "")}.log`);
      fs.renameSync(file, kept);
      session.warnings.push(
        `${name}.log: log GDA di perangkat dimulai ulang (kemungkinan terhapus karena restart) — ` +
          `file sebelumnya disimpan sebagai ${path.basename(kept)}.`
      );
    }
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, data);
    report(`${STEP_LABELS[name]} tersimpan (${records} record, ${kb(data.length)})`);
    return records;
  }
}

module.exports = { GdaDownloader, countGdaRecords };
