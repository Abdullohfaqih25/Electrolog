// Fungsi murni alamat IPv4: tanpa I/O, aman dipakai di mana saja dan mudah diuji.

/**
 * Validasi alamat IPv4 (dengan port opsional untuk target ELIXS).
 * @returns {{ ip: string, hostPort: string } | null}
 */
function parseIpv4(raw, allowPort = false) {
  if (!raw || typeof raw !== "string") return null;
  const cleaned = raw
    .trim()
    .replace(/^['"]|['"]$/g, "")
    .replace(/^https?:\/\//i, "")
    .trim();
  if (!cleaned) return null;

  const pattern = allowPort
    ? /^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?$/
    : /^(\d{1,3}(?:\.\d{1,3}){3})$/;

  const match = cleaned.match(pattern);
  if (!match) return null;

  const ip = match[1];
  const port = match[2];
  const octets = ip.split(".").map(Number);
  if (octets.length !== 4 || octets.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return null;
  }

  if (port !== undefined) {
    const portNum = Number(port);
    if (Number.isNaN(portNum) || portNum < 1 || portNum > 65535) return null;
    return { ip, hostPort: `${ip}:${portNum}` };
  }

  return { ip, hostPort: ip };
}

function ipToUint32(ip) {
  const parts = ip.split(".").map(Number);
  return (((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0);
}

// Cek apakah 2 IP berada pada subnet stasiun yang sama (netmask kartu jaringan DAN /24)
function isSameStationSubnet(pcIp, elixsIp, netmask = "255.255.255.0") {
  const pcInt = ipToUint32(pcIp);
  const elixsInt = ipToUint32(elixsIp);
  const maskInt = ipToUint32(netmask);

  const sameByNicMask = ((pcInt & maskInt) >>> 0) === ((elixsInt & maskInt) >>> 0);
  const sameSlash24 = ((pcInt & 0xffffff00) >>> 0) === ((elixsInt & 0xffffff00) >>> 0);

  return sameByNicMask && sameSlash24;
}

module.exports = { parseIpv4, ipToUint32, isSameStationSubnet };
