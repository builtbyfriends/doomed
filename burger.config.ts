export default {
  /** Identifies the app to the operating system, and names the folder that keeps its updates. */
  id: "dev.burger.square",
  name: "Square",
  /** Where installed apps listen for updates. It is fixed when the app is built. */
  updateServer: process.env.BURGER_UPDATE_SERVER ?? "http://localhost:4000",
};
