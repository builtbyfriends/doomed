import { feature, number, Text } from "doomed";

declare const process: { ppid: number };

/** Shows that the window stays the same. The app's code runs in a child of the process that has the window. */
export const Window = feature("window", {
  state: { process: number(), openedAt: number(), seconds: number() },
  actions: {},
  timers: {
    clock: {
      every: () => 200,
      run: (s, { now }) => {
        // Only a relaunch would start again from 0.
        if (s.process !== process.ppid) {
          s.process = process.ppid;
          s.openedAt = now;
        }
        s.seconds = Math.floor((now - s.openedAt) / 1000);
      },
    },
  },
  view: (s) => <Text color="muted">{`Same window, open for ${s.seconds} s (process ${s.process})`}</Text>,
});
