const crypto = require("crypto");

const LOGIN = { username: "admin", password: "admin", loginPath: "/login.cgi" };
const MAX_RELOGIN_ATTEMPTS = 2;

const delayMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Deteksi apakah respons HTTP terlempar kembali ke halaman login (Session Kicked / Expired) */
function isRedirectedToLoginPage(res, html) {
  const lowerHtml = String(html || "").toLowerCase();
  const responseUrl = String(res?.request?.res?.responseUrl || "").toLowerCase();

  if (responseUrl.includes("login.html") || responseUrl.includes("login.cgi")) {
    return true;
  }
  // Halaman yang memuat blok log <pre> adalah halaman log yang sah, walau ada link/teks "login.html" di dalamnya
  if (/<pre[\s>]/i.test(html)) {
    return false;
  }
  if (lowerHtml.includes("login.html")) {
    return true;
  }
  if (lowerHtml.includes('name="tempsessionid"') || lowerHtml.includes('name="locationid"')) {
    return true;
  }
  return false;
}

/**
 * Satu sesi login ke satu unit ELIXS melalui satu rute (IP PC -> IP ELIXS).
 * Perangkat hanya menerima satu sesi: login lain (PC/browser lain) menendang sesi ini,
 * jadi pembaca log memanggil relogin() bila respons terlempar ke halaman login.
 */
class ElixsSession {
  #network;
  #baseUrl;
  #pcIp;
  #cookie = null;
  /** Catatan untuk operator (login ulang, file dipertahankan, dsb.) */
  warnings = [];

  /** @param {import("../network/Network").Network} network */
  constructor(network, baseUrl, pcIp) {
    this.#network = network;
    this.#baseUrl = baseUrl;
    this.#pcIp = pcIp;
  }

  /** Buka sesi baru (login) pada rute ini. */
  static async open(network, baseUrl, pcIp) {
    const session = new ElixsSession(network, baseUrl, pcIp);
    await session.login();
    return session;
  }

  get cookie() {
    return this.#cookie;
  }

  /** HTTP client terikat ke IP PC rute ini */
  client(timeoutMs) {
    return this.#network.httpClient(this.#baseUrl, this.#pcIp, timeoutMs);
  }

  /** GET dengan cookie sesi saat ini */
  get(client, url, options = {}) {
    return client.get(url, { ...options, headers: { ...options.headers, Cookie: this.#cookie } });
  }

  // Login HMAC-MD5 seperti halaman login perangkat: hash(tempSessionID, hash(locationID, password))
  async login() {
    const http = this.client(8000);
    console.log(`🔐 Mencoba login dari ${this.#pcIp} ke ${this.#baseUrl}...`);

    const loginPage = await http.get("/login.html");
    const html = String(loginPage.data || "");
    const loc = html.match(/name="locationID"[^>]*value="([^"]+)"/);
    const tmp = html.match(/name="tempSessionID"[^>]*value="([^"]+)"/);
    if (!loc || !tmp) throw new Error("Token login tidak ditemukan pada halaman perangkat!");

    const locationID = loc[1];
    const tempSessionID = tmp[1];

    const innerHash = crypto.createHmac("md5", locationID).update(LOGIN.password).digest("hex").toUpperCase();
    const finalHash = crypto.createHmac("md5", tempSessionID).update(innerHash).digest("hex").toUpperCase();

    const cookie = `SessionID=${tempSessionID}`;
    const data = new URLSearchParams({
      query_name: "logon",
      username: LOGIN.username,
      password: "",
      locationID,
      tempSessionID,
      hash: finalHash,
    });

    const res = await http.post(LOGIN.loginPath, data, {
      headers: { Cookie: cookie, "Content-Type": "application/x-www-form-urlencoded" },
    });

    const found = (res.headers["set-cookie"] || []).find((c) => c.includes("SessionID="));
    this.#cookie = found ? found.split(";")[0] : cookie;
    console.log(found ? "✅ Login sukses." : "✅ Cookie sementara digunakan.");
    return this.#cookie;
  }

  /** Login ulang setelah sesi ditendang; catatan untuk operator ditambahkan hanya bila berhasil. */
  async relogin(warning) {
    await delayMs(700);
    await this.login();
    this.warnings.push(warning);
  }
}

module.exports = { ElixsSession, isRedirectedToLoginPage, MAX_RELOGIN_ATTEMPTS };
