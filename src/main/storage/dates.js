// Tanggal berdasarkan zona waktu lokal PC (WIB), bukan UTC
function getLocalDateInfo(date = new Date()) {
  const yyyy = String(date.getFullYear());
  const yy = yyyy.slice(-2);
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return {
    todayPrefix: `${mm}-${dd}-${yy}`, // Format baris log XP4: MM-DD-YY
    folderName: `${yyyy}-${mm}-${dd}`, // Format nama folder lokal: YYYY-MM-DD
  };
}

// Hari ini, kemarin, dan pukul 00:00 hari ini untuk satu siklus download
function downloadDates(now) {
  return {
    today: getLocalDateInfo(now),
    yesterday: getLocalDateInfo(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)),
    todayMidnight: new Date(now.getFullYear(), now.getMonth(), now.getDate()),
  };
}

module.exports = { getLocalDateInfo, downloadDates };
