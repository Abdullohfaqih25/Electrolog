// Merakit jendela utama dari kelas-kelas di src/renderer (dimuat terakhir oleh status.html).
(() => {
  const bridge = window.api; // diekspos oleh preload.js
  const status = new StatusPanel();
  const sidebar = new SidebarView();
  const downloads = new DownloadController({
    bridge,
    status,
    sidebar,
    results: new ResultsView(),
    retention: new RetentionView(),
  });
  const version = new VersionView(bridge);
  const editor = new ConfigEditor(bridge, () => downloads.configChanged());

  function init() {
    downloads.bind();
    version.bind();
    editor.bind();
    version.load();
    downloads.startFirstRun();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
