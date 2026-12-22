// Runs in a thread of its own, so that it still works while the app's code is frozen.
const parent = process.ppid;

setInterval(() => {
  // Once the process with the window is gone, the system gives this one another parent.
  if (process.ppid !== parent) process.kill(process.pid, "SIGKILL");
}, 1_000);
