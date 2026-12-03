const path = require("path");
const { Network } = require("../network/Network");
const { ConfigStore } = require("../config/ConfigStore");
const { AccessResolver } = require("../config/AccessResolver");
const { LogRetention } = require("../storage/LogRetention");
const { DownloadHistory } = require("../storage/DownloadHistory");
const { UnitDownloader } = require("../download/UnitDownloader");
const { DownloadService } = require("../download/DownloadService");
const { VersionService } = require("./VersionService");

/**
 * Merakit seluruh layanan main process. main.js memanggilnya dengan Electron asli;
 * uji memanggilnya dengan app/notify/jaringan palsu, sehingga yang diuji adalah rakitan yang sama.
 *
 * @param {{
 *   app: Electron.App,
 *   appRoot: string,
 *   notify: (title: string, body: string) => void,
 *   argv?: string[],
 *   env?: NodeJS.ProcessEnv,
 *   network?: Network,
 * }} deps
 */
function createServices({ app, appRoot, notify, argv = process.argv, env = process.env, network = new Network() }) {
  const logsRoot = () => path.join(app.getPath("desktop"), "Logs");
  const configStore = new ConfigStore({ app, env });
  const access = new AccessResolver({ configStore, network });
  const retention = new LogRetention({ logsRoot });
  const downloads = new DownloadService({
    access,
    retention,
    history: new DownloadHistory({ env }),
    unitDownloader: new UnitDownloader({ network, logsRoot }),
    notify,
  });
  const version = new VersionService({ app, appRoot, notify });
  return { argv, configStore, access, retention, downloads, version };
}

module.exports = { createServices };
