const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const { CONFIG_FILENAME, parseMultiConfigIni } = require("./ini");

// Folder instalasi (Program Files) hanya bisa ditulis Administrator: penyalinan dijalankan lewat UAC Windows.
// Path dikirim lewat variabel lingkungan + perintah ter-encode agar spasi/tanda kutip pada path tidak merusak perintah.
const COPY_AS_ADMIN_SCRIPT =
  "Start-Process -FilePath (Join-Path ([Environment]::SystemDirectory) 'cmd.exe') -Verb RunAs -Wait -WindowStyle Hidden " +
  "-ArgumentList ('/d /c copy /Y \"{0}\" \"{1}\"' -f $env:ELECTROLOG_SRC, $env:ELECTROLOG_DST)";

/** Jalankan skrip PowerShell (ter-encode) lalu selesai tanpa melempar error; hasil dinilai pemanggil. */
function runPowerShell(script, extraEnv) {
  return new Promise((resolve) => {
    execFile(
      path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
      ["-NoProfile", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
      { env: { ...process.env, ...extraEnv }, windowsHide: true },
      () => resolve()
    );
  });
}

// Berhasil/tidaknya dinilai pemanggil dari isi file sesudahnya (UAC dibatalkan = file tidak berubah).
function copyFileAsAdmin(src, dst, script = COPY_AS_ADMIN_SCRIPT) {
  return runPowerShell(script, { ELECTROLOG_SRC: src, ELECTROLOG_DST: dst });
}

/**
 * config.ini di folder instalasi aplikasi: satu lokasi tetap, dibaca ulang tiap kali (tanpa cache),
 * sehingga perubahan langsung berlaku pada siklus download berikutnya tanpa restart.
 */
class ConfigStore {
  #app;
  #env;

  /** @param {{ app: Electron.App, env?: NodeJS.ProcessEnv }} deps */
  constructor({ app, env = process.env }) {
    this.#app = app;
    this.#env = env;
  }

  /** Lokasi tunggal config.ini di folder instalasi aplikasi */
  get path() {
    if (this.#env.PORTABLE_EXECUTABLE_DIR) {
      return path.normalize(path.join(this.#env.PORTABLE_EXECUTABLE_DIR, CONFIG_FILENAME));
    }
    if (this.#app.isPackaged) {
      return path.normalize(path.join(path.dirname(this.#app.getPath("exe")), CONFIG_FILENAME));
    }
    return path.normalize(path.join(this.#app.getAppPath(), CONFIG_FILENAME));
  }

  /** Isi file apa adanya, atau null bila tidak terbaca. */
  #readText(configPath) {
    try {
      return fs.readFileSync(configPath, "utf8");
    } catch (_) {
      return null;
    }
  }

  /** @returns {{ path: string, content: string }} */
  read() {
    const configPath = this.path;
    return { path: configPath, content: this.#readText(configPath) ?? "" };
  }

  /** @returns {Promise<{ success: boolean, error?: string }>} */
  async save(content) {
    if (typeof content !== "string" || content.length > 65536) {
      return { success: false, error: "Isi konfigurasi tidak valid." };
    }
    const parsed = parseMultiConfigIni(content);
    if (!parsed.valid) return { success: false, error: parsed.reason };

    const configPath = this.path;
    const text = content.replace(/\r?\n/g, "\r\n");
    // Isi tidak berubah: tidak perlu menulis, jadi tidak perlu meminta izin Administrator
    if (this.#readText(configPath) === text) return { success: true };

    try {
      fs.writeFileSync(configPath, text, "utf8");
    } catch (err) {
      if (err.code !== "EPERM" && err.code !== "EACCES") {
        return { success: false, error: `Gagal menyimpan ${configPath}: ${err.message}` };
      }
      const tmpPath = path.join(os.tmpdir(), `electrolog-config-${process.pid}.ini`);
      fs.writeFileSync(tmpPath, text, "utf8");
      await copyFileAsAdmin(tmpPath, configPath);
      fs.rmSync(tmpPath, { force: true });
    }

    return this.#readText(configPath) === text
      ? { success: true }
      : { success: false, error: `Tidak dapat menyimpan ${configPath}.\nDiperlukan izin Administrator Windows.` };
  }
}

module.exports = { ConfigStore, copyFileAsAdmin, COPY_AS_ADMIN_SCRIPT };
