// @experiment-exempt: only runs for what `SoundSender` sends, which has the flag `native_sound`
// Plays sound files with AVAudioPlayer.
import { getClass, loadFramework, message, selector, type ObjectPointer, withAutoreleasePool } from "../objc";
import type { Player } from "../sounds";

const get = message({ args: ["ptr", "ptr"], returns: "ptr" });
const run = message({ args: ["ptr", "ptr"], returns: "void" });
const getBool = message({ args: ["ptr", "ptr"], returns: "bool" });
const setBool = message({ args: ["ptr", "ptr", "bool"], returns: "void" });
const getNumber = message({ args: ["ptr", "ptr"], returns: "f64" });
const setNumber = message({ args: ["ptr", "ptr", "f64"], returns: "void" });
const setFloat = message({ args: ["ptr", "ptr", "f32"], returns: "void" });
const dataWithBytes = message({ args: ["ptr", "ptr", "ptr", "u64"], returns: "ptr" });
const initWithData = message({ args: ["ptr", "ptr", "ptr", "ptr"], returns: "ptr" });

/** What AVAudioPlayer can do. */
const RATE = { min: 0.5, max: 2 };

let isLoaded = false;

export function openSound(bytes: Uint8Array): Player {
  // Apps without sound don't need it.
  if (!isLoaded) loadFramework("AVFoundation", "AVMakeRectWithAspectRatioInsideRect");
  isLoaded = true;
  const player = withAutoreleasePool((): ObjectPointer | null => {
    const data = bytes.byteLength > 0 && dataWithBytes(getClass("NSData"), selector("dataWithBytes:length:"), bytes, bytes.byteLength);
    return data ? initWithData(get(getClass("AVAudioPlayer"), selector("alloc")), selector("initWithData:error:"), data, null) : null;
  });
  if (!player) throw new Error("macOS doesn't know this kind of sound file");
  setBool(player, selector("setEnableRate:"), true);
  run(player, selector("prepareToPlay"));
  let [shownRate, shownVolume] = [1, 1];
  return {
    duration: getNumber(player, selector("duration")),
    get isPlaying() {
      return getBool(player, selector("isPlaying"));
    },
    get time() {
      return getNumber(player, selector("currentTime"));
    },
    set time(seconds) {
      setNumber(player, selector("setCurrentTime:"), seconds);
    },
    play: () => void getBool(player, selector("play")),
    pause: () => run(player, selector("pause")),
    set(rate, volume) {
      const allowed = Math.min(RATE.max, Math.max(RATE.min, rate));
      if (allowed !== shownRate) setFloat(player, selector("setRate:"), (shownRate = allowed));
      if (volume !== shownVolume) setFloat(player, selector("setVolume:"), (shownVolume = volume));
    },
    close() {
      run(player, selector("stop"));
      run(player, selector("release"));
    },
  };
}
