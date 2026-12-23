const { app, BrowserWindow, nativeTheme } = require("electron");
const { join } = require("node:path");

nativeTheme.themeSource = "dark";
app.whenReady().then(() => {
  const window = new BrowserWindow({ title: "Bench", width: 900, height: 700, useContentSize: true, backgroundColor: "#161615" });
  window.loadFile(join(__dirname, "web", "index.html"));
});
app.on("window-all-closed", () => app.quit());
