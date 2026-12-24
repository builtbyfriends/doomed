import { Prose, Section, Source } from "../components/prose";
import { Delta } from "../figures/delta";
import { Formula, TwoChanges } from "../figures/formula";
import { AutoUpdater, Installer, WebPage } from "../figures/history";
import { Trial } from "../figures/trial";
import { TwoProcesses, UpdateTimeline } from "../figures/update";

export const History = () => (
  <Section title="A short history of updates">
    <Prose>
      {[
        "In the drawings on this page, a color is a version of the code. A shape is the state: what the app remembers about your work. Keep your eyes on the shape.",
        "First there was the installer. To get version 2, you closed the app, downloaded all of it again, and opened the new one.",
      ]}
    </Prose>
    <Installer />
    <Prose>
      {[
        "You got the new color. But the star is gone. The work was in the memory of version 1, and version 1 isn't running anymore. If the app didn't save it to a file, you start again.",
        "Then apps learned to download updates by themselves. That's better, isn't it?",
      ]}
    </Prose>
    <AutoUpdater />
    <Prose>
      {[
        "Only the download moved. The new version is on your computer, but it waits for you to restart. Until you do, you have the old code. And when you do, the star is still gone.",
        "The web made this much easier. There's no download that you can see, and nothing to install.",
      ]}
    </Prose>
    <WebPage />
    <Prose>
      {[
        "But a refresh is a restart with another name. You get the new code, and a page that knows nothing about the last one.",
        "All three have the same problem. New code always comes with new state. To change one, you lose the other.",
        "What if you could change only the color?",
      ]}
    </Prose>
  </Section>
);

export const Way = () => (
  <Section title="The Doomed way">
    <Prose>{["To change the code and keep the state, you first have to know which is which. In most apps you can't: the state is in thousands of objects, and the code holds on to them. In Doomed, an app has two parts."]}</Prose>
    <Formula />
    <Prose>
      {[
        "The state is plain data. The view is a function that gets the state and says what the window looks like. The window is only the result. You never change it yourself.",
        "So there are only two things that can change. Try both.",
      ]}
    </Prose>
    <TwoChanges />
    <Prose>
      {[
        "When the state changes, the same view runs again with the new state. That's what happens when you click something. In these drawings, a purple flash means that code ran.",
        "When the view changes, the new view runs with the same state. That's an update. To the app it's almost the same thing as a click.",
        "An action changes the shape, and an update changes the color. The rest of this page is about how to do that in a real app, which is open, on somebody else's computer.",
      ]}
    </Prose>
  </Section>
);

export const Processes = () => (
  <Section title="Two processes">
    <Prose>
      {[
        "Here's the first problem. The code of a Doomed app is machine code, and a running program can't load new machine code into itself. It can start another program. But then who has the window?",
        "Doomed gives the window to a process of its own. Your code runs in another one, and the two send each other messages.",
      ]}
    </Prose>
    <TwoProcesses />
    <Prose>
      {[
        "The window process knows nothing about your app. It sends a click down, and it draws what comes back. The state and the view are both in the app process.",
        "That means the app process can be replaced, and the window doesn't have to close. This is a whole update. Play it, then drag the slider to look at one moment for longer.",
      ]}
    </Prose>
    <UpdateTimeline />
    <Prose>
      {[
        "Version 1 keeps working until version 2 is ready. Then it hands over the state and stops, and the next drawing comes from version 2. If you type at that moment, the window process keeps the keys and gives them to version 2.",
        "The time between the two is less than you can see: 0.3 to 1 ms in our test. A screen that shows 120 pictures a second shows one every 8 ms.",
      ]}
    </Prose>
    <Source>Measured on Linux x64 with `packages/doomed/test/measure.ts`, on a small app.</Source>
  </Section>
);

export const Difference = () => (
  <Section title="Sending the difference">
    <Prose>{["There's a second problem. The executable of a small app is 61 MB, because all of Bun is in it. You don't want to download that each time someone fixes a typo. But how much of it is new?"]}</Prose>
    <Delta />
    <Prose>
      {[
        "Each square is 7.8 KB of the executable. We changed one color in the app, and the update was one square.",
        "Your app already has all the others, in version 1. So the server sends only the difference, signed with your key, and the app makes version 2 from it. A bigger change is a bigger difference: a new class with a few methods was 1.1 MB.",
        "And if an app was closed for ten updates? It downloads ten differences, then starts only the last version.",
      ]}
    </Prose>
    <Source>Measured on Linux x64 with `packages/doomed/test/measure.ts`.</Source>
  </Section>
);

export const Broken = () => (
  <Section title="When an update is broken">
    <Prose>
      {[
        "Nobody has to click a button to get an update. That's also a risk, because nobody can say no to a bad one. What happens if version 2 crashes?",
        "Doomed doesn't trust a new version yet. For its first five seconds, it's on trial.",
      ]}
    </Prose>
    <Trial />
    <Prose>
      {[
        "Version 2 crashed, so version 1 started again, with the star that it handed over. The app doesn't try version 2 a second time. It waits for the next version, and that one passed.",
        "The same happens when a new version can't start within three seconds.",
      ]}
    </Prose>
  </Section>
);
