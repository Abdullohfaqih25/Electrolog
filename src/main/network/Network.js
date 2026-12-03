const os = require("os");
const dgram = require("dgram");
const http = require("http");
const axios = require("axios");
const { parseIpv4 } = require("./ipv4");

/**
 * Akses ke kartu jaringan PC. Satu-satunya tempat yang menyentuh os/dgram/http untuk jaringan,
 * sehingga uji bisa memberi daftar adaptor palsu lewat konstruktor.
 */
class Network {
  #os;

  /** @param {{ networkInterfaces(): object }} [osLike] default modul os Node */
  constructor(osLike = os) {
    this.#os = osLike;
  }

  /** Seluruh IPv4 aktif pada kartu jaringan PC lokal (hanya untuk info & netmask). */
  ipv4Interfaces() {
    let nets;
    try {
      nets = this.#os.networkInterfaces();
    } catch (err) {
      // Windows GetAdaptersAddresses bisa gagal sesaat (mis. banyak adaptor / adaptor DHCP berganti status)
      console.warn("⚠️ Gagal membaca daftar kartu jaringan:", err.message);
      return [];
    }
    const results = [];

    for (const [ifaceName, addresses] of Object.entries(nets)) {
      if (!Array.isArray(addresses)) continue;
      for (const info of addresses) {
        const isV4 = info.family === "IPv4" || info.family === 4;
        if (!isV4 || info.internal) continue;
        if (!parseIpv4(info.address, false)) continue;
        results.push({
          ifaceName,
          address: info.address,
          netmask: parseIpv4(info.netmask, false) ? info.netmask : "255.255.255.0",
        });
      }
    }

    return results;
  }

  /**
   * IP PC benar-benar bisa dipakai sebagai alamat sumber saat ini? Tanya langsung ke Windows lewat bind():
   * gagal bila IP tidak terpasang, kabelnya dicabut (Tentative), atau bentrok (Duplicate) — tanpa bergantung pada daftar adaptor.
   * @returns {Promise<boolean>}
   */
  canBind(ip) {
    return new Promise((resolve) => {
      const sock = dgram.createSocket("udp4");
      sock.once("error", () => {
        try {
          sock.close();
        } catch (_) {}
        resolve(false);
      });
      sock.bind(0, ip, () => {
        sock.close();
        resolve(true);
      });
    });
  }

  /** HTTP client terikat (bound) ke kartu jaringan PC spesifik; tanpa keep-alive (perangkat menutup tiap koneksi). */
  httpClient(baseUrl, localIp, timeoutMs) {
    const httpAgent = new http.Agent({
      localAddress: localIp,
      keepAlive: false,
    });
    return axios.create({
      baseURL: baseUrl,
      timeout: timeoutMs,
      httpAgent,
    });
  }
}

module.exports = { Network };
