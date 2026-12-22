const { app, BrowserWindow } = require("electron");
const { join } = require("node:path");

app.whenReady().then(() => {
  const window = new BrowserWindow({ title: "Bench", width: 900, height: 700, useContentSize: true, backgroundColor: "#f7f7f5" });
  window.loadFile(join(__dirname, "web", "index.html"));
});
app.on("window-all-closed", () => app.quit());
