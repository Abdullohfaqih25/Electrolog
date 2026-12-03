const fs = require("fs");
const { CONFIG_FILENAME, parseMultiConfigIni } = require("./ini");
const { isSameStationSubnet } = require("../network/ipv4");

/**
 * Validasi pasangan Dual-LAN PC & seluruh unit ELIXS (1 s.d. 3 unit) terhadap kartu jaringan PC ini,
 * lalu susun rute failover tiap unit. Hasilnya objek biasa (aman dikirim lewat IPC).
 */
class AccessResolver {
  #configStore;
  #network;

  /** @param {{ configStore: import("./ConfigStore").ConfigStore, network: import("../network/Network").Network }} deps */
  constructor({ configStore, network }) {
    this.#configStore = configStore;
    this.#network = network;
  }

  async resolve() {
    const configPath = this.#configStore.path;
    const localInterfaces = this.#network.ipv4Interfaces();
    const detectedLocalIps = localInterfaces.map((i) => i.address);
    const denied = (error, pcIps = [], units = []) => ({
      authorized: false,
      pcIps,
      units,
      source: configPath,
      detectedLocalIps,
      error,
    });

    if (!fs.existsSync(configPath) || !fs.statSync(configPath).isFile()) {
      return denied(
        `File konfigurasi tidak ditemukan di folder instalasi:\n${configPath}\n` +
          `Pastikan instalasi utuh atau hubungi Administrator untuk memulihkan ${CONFIG_FILENAME}.`
      );
    }

    let content = "";
    try {
      content = fs.readFileSync(configPath, "utf8");
    } catch (err) {
      return denied(`Gagal membaca ${configPath}: ${err.message}`);
    }

    const parsed = parseMultiConfigIni(content);
    if (!parsed.valid) {
      return denied(
        `Konfigurasi pada ${configPath} tidak valid:\n${parsed.reason}\n\n` +
          `(Administrator dapat mengedit file tersebut menggunakan Notepad -> Run as administrator).`
      );
    }

    // Tandai status aktif tiap IP PC: aktif = Windows mengizinkan IP ini dipakai sebagai alamat sumber saat ini
    const enrichedPcIps = await Promise.all(
      parsed.pcIps.map(async (pcEntry) => {
        const matchedNic = localInterfaces.find((nic) => nic.address === pcEntry.ip);
        return {
          ...pcEntry,
          active: await this.#network.canBind(pcEntry.ip),
          ifaceName: matchedNic ? matchedNic.ifaceName : null,
          netmask: matchedNic ? matchedNic.netmask : "255.255.255.0",
        };
      })
    );

    // Validasi 1: Setiap IP ELIXS wajib satu subnet/stasiun dengan minimal satu IP PC resmi di config.ini
    for (const unit of parsed.units) {
      for (const ep of unit.endpoints) {
        // Utamakan pasangan posisi yang sejajar (PC ip1 <-> ELIXS ip1, PC ip2 <-> ELIXS ip2)
        const preferredPc = enrichedPcIps.find((p) => p.slot.toLowerCase() === ep.slotKey);
        const matchingPcList = [];
        if (preferredPc && isSameStationSubnet(preferredPc.ip, ep.ip, preferredPc.netmask)) {
          matchingPcList.push(preferredPc);
        }
        for (const p of enrichedPcIps) {
          if (!matchingPcList.includes(p) && isSameStationSubnet(p.ip, ep.ip, p.netmask)) {
            matchingPcList.push(p);
          }
        }

        if (matchingPcList.length === 0) {
          const pcSummary = enrichedPcIps.map((p) => p.ip).join(" / ");
          return denied(
            `Akses Lintas Subnet/Stasiun Ditolak!\n` +
              `Target ${unit.name} (${ep.slot}: ${ep.hostPort}) tidak berada pada subnet yang sama dengan IP PC stasiun (${pcSummary}).`,
            enrichedPcIps,
            parsed.units
          );
        }

        ep.pairedPcIps = matchingPcList;
      }
    }

    // Validasi 2: Minimal salah satu IP PC resmi (LAN 1 atau LAN 2) wajib benar-benar aktif di kartu jaringan PC ini
    const activePcIps = enrichedPcIps.filter((p) => p.active);
    if (activePcIps.length === 0) {
      const expectedText = enrichedPcIps.map((p) => p.ip).join(" atau ");
      const detectedText = detectedLocalIps.length > 0 ? detectedLocalIps.join(", ") : "tidak ada jaringan aktif";
      return denied(
        `Akses Ditolak! PC ini (IP terdeteksi: ${detectedText}) tidak memiliki kartu jaringan yang cocok dengan PC resmi stasiun (${expectedText}).\n\n` +
          `Jika ini PC stasiun baru, Administrator dapat menyesuaikan ${configPath} melalui Notepad (Run as administrator).`,
        enrichedPcIps,
        parsed.units
      );
    }

    // Susun daftar rute failover yang aktif untuk masing-masing unit ELIXS
    const resolvedUnits = parsed.units.map((unit) => {
      const candidateRoutes = [];
      for (const ep of unit.endpoints) {
        for (const pc of ep.pairedPcIps) {
          if (pc.active) {
            candidateRoutes.push({
              slotLabel: ep.slot,
              slotKey: ep.slotKey,
              pcIp: pc.ip,
              ifaceName: pc.ifaceName,
              elixsIp: ep.ip,
              elixsHostPort: ep.hostPort,
            });
          }
        }
      }
      return {
        index: unit.index,
        name: unit.name,
        folderTag: unit.folderTag,
        endpoints: unit.endpoints.map((e) => ({
          slot: e.slot,
          slotKey: e.slotKey,
          ip: e.ip,
          hostPort: e.hostPort,
        })),
        candidateRoutes,
      };
    });

    return {
      authorized: true,
      pcIps: enrichedPcIps,
      units: resolvedUnits,
      source: configPath,
      detectedLocalIps,
    };
  }
}

module.exports = { AccessResolver };
