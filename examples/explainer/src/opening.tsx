import { Stack, Text } from "doomed";
import { Prose } from "./components/prose";

export const Opening = () => (
  <Stack gap="lg">
    <Stack gap="md">
      <Text role="heading" size="xl">
        Doomed, visualized
      </Text>
      <Text color="muted">How a desktop app can change while it's open.</Text>
    </Stack>
    <Prose>
      {[
        "Think of the last time an app asked you to restart it. You had things open. The new version was already on your computer. So why did it need you to stop?",
        "Doomed is a framework for desktop apps that never ask. You write TypeScript, and it becomes one executable of machine code. When you publish a new version, the apps that are open change to it. The windows stay open, and so does the work in them.",
        "To see how, we don't start with Doomed. We start with what everybody did before it.",
      ]}
    </Prose>
  </Stack>
);
