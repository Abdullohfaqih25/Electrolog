// Titik masuk Electron (composition root): merakit layanan dari src/main, mendaftarkan IPC, dan membuat jendela.
// Logika aplikasi ada di src/main/** — file ini hanya menyambungkan Electron dengan layanan tersebut.
const { app, BrowserWindow, ipcMain, Notification, nativeTheme } = require("electron");
const path = require("path");
const os = require("os");
const { smartMigrateConfigIni } = require("./src/main/config/ini");

// Mode CLI khusus installer NSIS: migrasi struktur config.ini lalu langsung keluar tanpa membuka GUI
const migrateFlagIndex = process.argv.indexOf("--migrate-config");
if (migrateFlagIndex !== -1) {
  try {
    smartMigrateConfigIni(process.argv[migrateFlagIndex + 1], process.argv[migrateFlagIndex + 2]);
  } catch (err) {
    console.error("⚠️ Gagal menjalankan migrasi config.ini:", err.message);
  }
  process.exit(0);
}

const { createServices } = require("./src/main/app/services");
const { registerIpc } = require("./src/main/app/ipc");

// Wajib sebelum Notification pertama dan sama dengan build.appId, agar toast Windows tampil atas nama aplikasi
app.setAppUserModelId("com.electrolog.app");

// Notifikasi OS (Windows toast), tetap terlihat walau jendela diminimalkan
function notify(title, body) {
  try {
    if (Notification.isSupported()) new Notification({ title, body }).show();
  } catch (err) {
    console.warn("⚠️ Gagal menampilkan notifikasi sistem:", err.message);
  }
}

registerIpc(ipcMain, createServices({ app, appRoot: __dirname, notify }));

// === BUAT JENDELA ===
// Mica (Windows 11 22H2+, build 22621): latar jendela mengambil warna wallpaper. Di Windows 10 diabaikan -> latar solid.
const SUPPORTS_MICA = process.platform === "win32" && Number(os.release().split(".")[2]) >= 22621;
const SPLASH_MIN_MS = 1200; // splash tampil minimal 1,2 detik agar tidak sekadar berkedip
let mainWindow = null;

function createWindow() {
  nativeTheme.themeSource = "dark"; // Mica & bingkai jendela tetap gelap walau Windows memakai tema terang
  const startedAt = Date.now();

  const splash = new BrowserWindow({
    width: 440,
    height: 280,
    frame: false,
    transparent: true,
    resizable: false,
    skipTaskbar: true,
    show: false,
  });
  splash.loadFile("splash.html", { query: { v: app.getVersion() } });
  splash.once("ready-to-show", () => splash.show());

  // show: false + ready-to-show = tidak ada kilatan putih sebelum halaman gelap selesai digambar
  mainWindow = new BrowserWindow({
    width: 920,
    height: 720,
    show: false,
    ...(SUPPORTS_MICA ? { backgroundMaterial: "mica" } : { backgroundColor: "#15191e" }),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false, // jadwal download per jam tetap tepat walau jendela diminimalkan
    },
  });
  // Tanpa menu bawaan Electron (Reload / Force Reload / Toggle Developer Tools) — tidak untuk operator
  mainWindow.removeMenu();
  mainWindow.loadFile("status.html", { query: { material: SUPPORTS_MICA ? "1" : "0" } });
  mainWindow.once("ready-to-show", () => {
    setTimeout(() => {
      mainWindow.show();
      if (!splash.isDestroyed()) splash.destroy();
    }, Math.max(0, SPLASH_MIN_MS - (Date.now() - startedAt)));
  });
}

// === APP ===
// Satu instance saja: instance kedua akan login ke ELIXS yang sama dan menendang sesi instance pertama
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
  app.whenReady().then(createWindow);
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
