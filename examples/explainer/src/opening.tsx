import { Stack, Text } from "doomed";
import { P } from "./components/prose";

export const Opening = () => (
  <Stack gap="md">
    <Text role="heading" size="xl">
      How Doomed works
    </Text>
    <Text size="lg" color="muted">
      A desktop app that changes while you use it.
    </Text>
    <P>Doomed is a framework for desktop apps, written in TypeScript for Bun. You write features in TypeScript. Doomed compiles them to one executable of machine code, and draws the window itself. There's no web view.</P>
    <P>When you publish a new version, every open app changes to it. Nobody clicks a button, and no window closes.</P>
    <P>This page explains how. It's a Doomed app too, built for the browser. Press things.</P>
  </Stack>
);
