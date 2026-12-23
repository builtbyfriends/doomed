import { Badge, Canvas, Choice, choice, circles, feature, flag, lines, number, Press, rects, spring, Stack, Surface, Text } from "doomed";

const PROFILES = {
  crisp: { stiffness: 720, damping: 54, desc: "Critically damped, zero overshoot, fast settle (~190ms)" },
  balanced: { stiffness: 400, damping: 28, desc: "Subtle 5% overshoot, natural tactile settle (~390ms)" },
  expressive: { stiffness: 280, damping: 16, desc: "Lively 18% overshoot, playful settle (~620ms)" },
  jelly: { stiffness: 400, damping: 4, desc: "Under-damped jelly ringing (>70% overshoot — flagged by auditMotion)" },
} as const;

type ProfileName = keyof typeof PROFILES;

export const SpringLab = feature("springLab", {
  state: {
    profile: choice(["crisp", "balanced", "expressive", "jelly"]),
    targetRight: flag(false),
    running: flag(false),
    elapsedMs: number(0),
    fromX: number(40),
    toX: number(40),
  },
  actions: {
    setProfile: {
      input: { profile: choice(["crisp", "balanced", "expressive", "jelly"]) },
      run: (s, { profile }) => {
        s.profile = profile;
      },
    },
    launch: {
      run: (s) => {
        const cfg = PROFILES[s.profile as ProfileName];
        const currentX = s.running ? spring(s.fromX, s.toX, s.elapsedMs, cfg.stiffness, cfg.damping) : s.toX;
        s.targetRight = !s.targetRight;
        s.fromX = currentX;
        s.toX = s.targetRight ? 420 : 40;
        s.elapsedMs = 0;
        s.running = true;
      },
    },
    reset: {
      run: (s) => {
        s.targetRight = false;
        s.fromX = 40;
        s.toX = 40;
        s.elapsedMs = 0;
        s.running = false;
      },
    },
  },
  timers: {
    tick: {
      every: (s) => (s.running && s.elapsedMs < 1_600 ? "frame" : null),
      run: (s) => {
        s.elapsedMs += 16;
        if (s.elapsedMs >= 1_600) s.running = false;
      },
    },
  },
  checks: {
    "Elapsed time stays non-negative": (s) => s.elapsedMs >= 0 && s.elapsedMs <= 1_600,
  },
  view(s, a) {
    const profile = s.profile as ProfileName;
    const cfg = PROFILES[profile];
    const x = s.running ? spring(s.fromX, s.toX, s.elapsedMs, cfg.stiffness, cfg.damping) : s.toX;

    // Guide track + target line + sampled trail dots + live spring puck
    const guides = lines(3)
      .add(40, 72, 420, 72, 2, "muted")
      .add(40, 44, 40, 100, 1.5, "info")
      .add(420, 44, 420, 100, 1.5, "success");

    const trail = circles(10);
    for (let i = 1; i <= 8; i++) {
      const sampleT = Math.max(0, s.elapsedMs - i * 24);
      const sx = s.running ? spring(s.fromX, s.toX, sampleT, cfg.stiffness, cfg.damping) : x;
      trail.add(sx, 72, 3, profile === "jelly" ? "danger" : "info");
    }

    const puck = rects(1).add(x - 18, 54, 36, 36, profile === "jelly" ? "danger" : "accent");

    return (
      <Stack gap="md">
        <Choice
          label="Spring Profile"
          value={profile}
          options={[
            { value: "crisp", label: "Crisp" },
            { value: "balanced", label: "Balanced" },
            { value: "expressive", label: "Expressive" },
            { value: "jelly", label: "Jelly (Bad)" },
          ]}
          onChange={(p) => a.setProfile({ profile: p as ProfileName })}
        />

        <Surface color="surfaceLow" padding="sm">
          <Stack direction="row" spread align="center">
            <Text color="muted">{cfg.desc}</Text>
            <Badge label={`x=${Math.round(x)}px · ${s.elapsedMs}ms`} color={profile === "jelly" ? "danger" : "accent"} />
          </Stack>
        </Surface>

        <Stack direction="row" gap="sm">
          <Press label="Launch Spring" color="accent" onPress={() => a.launch()} />
          <Press label="Reset Spring" onPress={() => a.reset()} />
        </Stack>

        <Surface label="Spring Canvas Frame" padding="sm">
          <Canvas
            label="Spring Track"
            width={560}
            height={144}
            shapes={[
              guides,
              trail,
              puck,
              { x: 24, y: 18, text: "Start (40px)", size: "xs", color: "muted" },
              { x: 394, y: 18, text: "Target (420px)", size: "xs", color: "success" },
            ]}
          />
        </Surface>
      </Stack>
    );
  },
});
