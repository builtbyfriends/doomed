import { Terminal } from "./components/code";
import { Note, P, Points, Section } from "./components/prose";
import { Counter, Readers } from "./figures/counter";
import { DeltaFigure } from "./figures/delta";
import { Rewind } from "./figures/rewind";
import { RollbackFigure } from "./figures/rollback";
import { Sync } from "./figures/sync";
import { UpdateFigure } from "./figures/update";

export const Updates = () => (
  <>
    <Section title="One app, two processes">
      <P>A program can't replace its own machine code while it runs. So a Doomed app is two programs.</P>
      <P>The window process owns the window. It draws, and it gets the clicks and keys. The app process runs your code, and tells the window process what to draw.</P>
      <P>An update replaces the app process. The window process doesn't notice much: the next drawing comes from somebody else.</P>
      <UpdateFigure />
      <P>Keys that someone presses during the change aren't lost. The window process keeps them, and gives them to the new version.</P>
    </Section>
    <Section title="Most of an app doesn't change">
      <P>An executable is big, because Bun is in it. But two versions of your app are almost the same file. Doomed compares them and sends the difference.</P>
      <DeltaFigure />
      <Note>Measured on Linux x64 with `packages/doomed/test/measure.ts`: a small app where one color changed. A new class with a few methods was 1.1 MB. From the end of the old version to the start of the new one took 0.3 ms to 1 ms.</Note>
      <P>Each difference fits only the version before it. An app that was closed for three updates downloads three differences, and then starts only the last version.</P>
    </Section>
    <Section title="When an update is broken">
      <P>An update that nobody has to accept is also one that nobody can refuse. So each new version is on trial for its first five seconds.</P>
      <RollbackFigure />
      <P>The same happens if the new version can't load, or needs more than three seconds to start.</P>
    </Section>
  </>
);

export const Writing = () => (
  <Section title="A feature is state, actions and a view">
    <P>To hand over an app, Doomed has to know all of its state. That's why state isn't spread over the code. A feature says what it remembers, what can change it, and what it looks like.</P>
    <Counter />
    <P>Only actions change the state. State is plain data with a type for each field, so Doomed can save it, send it to the next version, and compare it with the version before. If a new version would lose a field, `doomed publish` stops and says which one.</P>
  </Section>
);

export const Agents = () => (
  <>
    <Section title="Every step can happen again">
      <P>An action can't read the clock, ask for a random number or wait for a server. It gets the time and the randomness from Doomed, which writes both in a log.</P>
      <P>So a log is enough to make the app again. The same steps always give the same state. Move the slider to go back, then add something to continue from there.</P>
      <Rewind />
      <P>Agents write the code of Doomed apps, and this is how they find bugs. They open the log of a run, go back to the step before the bug, change the code, and look again. `doomed explore` does the opposite: it uses the app at random until a rule breaks, then gives the shortest list of steps that breaks it.</P>
      <Terminal label="Go back in a terminal" text={'$ doomed press "Add Mug"\n#4 shop.add {"id":"p1"}\n    shop.cart: added [0] {"id":"p1","quantity":1}\n$ doomed rewind 3'} />
    </Section>
    <Section title="One label for everyone">
      <P>A person sees a button. An agent needs text, and a screen reader needs a name and a role. In Doomed they all come from the same label, so they can't disagree.</P>
      <Readers />
      <P>Change the count here and look at the counter above. It's the same feature, so it's the same state.</P>
    </Section>
  </>
);

export const Sharing = () => (
  <Section title="Show it now, send it later">
    <P>Some state belongs to more than one person. Doomed changes your copy at once and puts the change in a queue. When there's a network, the queue goes to the server.</P>
    <P>Take Ann offline, then sell as both of them. Ann's app keeps working. Put her online again and look at what happens to her changes.</P>
    <Sync />
    <P>Ann's app sent what she did, not the number that she saw. The server sold one mug for each change, on top of what Bo did. If it had taken her number, Bo's sales would be gone.</P>
    <Note>This figure is a small model with the same rules. In an app, `defineSync` does this. The queue is on disk, so it's still there after a restart.</Note>
  </Section>
);

export const Outside = () => (
  <Section title="What it can't do">
    <Points
      items={[
        ["Replace the window live", "An update that changes Bun, or the messages between the two processes, waits until the next launch."],
        ["Build for another computer", "`bun compile` makes an executable for the system that it runs on. To publish for macOS and Linux, publish from both."],
        ["Run code from text", "There's no `eval` and no `new Function`. An executable has no interpreter in it."],
        ["Use any CSS", "Elements take colors, spaces and sizes from the design of the app. `doomed check` stops a build where people can't read the text."],
      ]}
    />
    <P>To make your first app, start with the README in the repository.</P>
  </Section>
);
