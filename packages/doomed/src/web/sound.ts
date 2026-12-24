// Makes an `<audio>` do what a `Sound` element says.

export interface SoundProps {
  src: string;
  playing: boolean;
  at?: number;
  rate?: number;
  volume?: number;
}

/** What is used of an `HTMLAudioElement`. */
export interface AudioNode {
  src: string;
  currentTime: number;
  playbackRate: number;
  volume: number;
  readonly paused: boolean;
  readonly ended: boolean;
  readonly seeking: boolean;
  readonly readyState: number;
  play(): Promise<void>;
  pause(): void;
  __dmSound?: SoundProps;
  __dmStarts?: boolean;
}

/** Seconds that a sound may be ahead or behind. A jump is louder than a small difference. */
const DRIFT = 0.25;

/** The app's `at` leads. So the same recording of an app always shows the same, whether there is sound or not. */
export function followSound(audio: AudioNode, props: SoundProps): void {
  const { src, playing, at, rate = 1, volume = 1 } = props;
  const before = audio.__dmSound;
  audio.__dmSound = props;
  if (before?.src !== src) audio.src = src;
  if (audio.playbackRate !== rate) audio.playbackRate = rate;
  if (audio.volume !== volume) audio.volume = volume;
  // Before it knows its length, it can't go to a time.
  const isLoaded = audio.readyState >= 1;
  if (at !== undefined && isLoaded && !audio.seeking && Math.abs(audio.currentTime - at) > (playing ? DRIFT * rate : 0.01)) audio.currentTime = at;
  if (!playing) {
    if (!audio.paused) audio.pause();
  } else if (audio.paused && !audio.ended && !audio.__dmStarts) {
    audio.__dmStarts = true;
    // Browsers refuse sound before the first click or key in a page.
    audio.play().then(
      () => (audio.__dmStarts = false),
      () => setTimeout(() => (audio.__dmStarts = false), 500),
    );
  }
}

/** A page in the background gets no frames, so its `at` stands still. */
export function pauseWhenHidden(audio: AudioNode, page: { hidden?: boolean; addEventListener?(type: string, listener: () => void): void }): void {
  page.addEventListener?.("visibilitychange", () => {
    const props = audio.__dmSound;
    if (props?.playing && props.at !== undefined && page.hidden) audio.pause();
  });
}
