import { Terminal } from "../components/code";
import { Prose, Rule, Section } from "../components/prose";
import { Counter, Readers } from "../figures/counter";
import { Rendering } from "../figures/render";
import { Rewind } from "../figures/rewind";
import { Sharing } from "../figures/sync";

export const State = () => (
  <Section title="Managing state">
    <Prose>
      {[
        "All of this works only if Doomed can find the state. So where do you put it?",
        "You put it in a feature. A feature has three parts: the state that it remembers, the actions that change it, and a view of it. This one is real. Press the button below the code.",
      ]}
    </Prose>
    <Counter />
    <Prose>{["The button calls an action. The action changes the state. The view runs again. It's always in that order, and there are four rules that keep it that way."]}</Prose>
    <Rule title="Rule #0: State is plain data with a type">
      {["Each field says what it is, such as `number(3)` or `text()`. So Doomed can write the state down, give it to another process and read it there. It can't do that with a function or an open file."]}
    </Rule>
    <Rule title="Rule #1: Only actions change state">{["A view can read the state, but it can't change it. When something is wrong in the state, you know where to look."]}</Rule>
    <Rule title="Rule #2: An action doesn't wait">
      {["There's no `await` in an action. It starts, it changes the state, and it's done. That's why an update always finds a moment when nothing is half finished."]}
    </Rule>
    <Rule title="Rule #3: A new version can't lose a field">
      {["If version 2 has a field with another name, it says what the name `was`. If you forget, `doomed publish` stops and tells you which field people would lose."]}
    </Rule>
  </Section>
);

export const Render = () => (
  <Section title="Rendering">
    <Prose>{["When the state changes, the view runs again. You may think that this is slow. Does a list with a thousand rows run a thousand rows for each click? Watch what flashes."]}</Prose>
    <Rendering />
    <Prose>
      {[
        "The feature runs, because its state changed. It has three rows, and gives each one its part of the state. Two of them get the same as last time, so Doomed uses their last result.",
        "It's the same in the window. Doomed compares the new drawing with the last one, and only draws the area that's different.",
      ]}
    </Prose>
  </Section>
);

export const Back = () => (
  <Section title="Going back in time">
    <Prose>
      {[
        "If actions are the only way to change the state, what do you get when you write down each action?",
        "You get the whole app. Start from nothing, do the same actions in the same order, and you have the same state again. Drag the slider to go back. Then add something, and see what happens to the steps after it.",
      ]}
    </Prose>
    <Rewind />
    <Prose>
      {[
        "There's one catch. If an action looks at the clock or picks a random number, it gives another result the second time. So actions can't do that by themselves. They get the time and the random numbers from Doomed, and Doomed writes them in the log too.",
        "Agents write the code of Doomed apps, and they find bugs this way. They take the log of a run, go back to the step before the bug, change the code and look again.",
      ]}
    </Prose>
    <Terminal label="Go back in a terminal" text={'$ doomed press "Add Mug"\n#4 shop.add {"id":"p1"}\n    shop.cart: added [0] {"id":"p1","quantity":1}\n$ doomed rewind 3'} />
    <Prose>{["`doomed explore` finds bugs that nobody saw yet. It uses the app at random until one of your checks fails, then gives you the shortest list of steps that breaks it."]}</Prose>
  </Section>
);

export const Shared = () => (
  <Section title="Sharing state">
    <Prose>{["So far, the state was on one computer. But what if two people look at the same thing, and one of them has no network?", "Ann and Bo sell mugs from the same shelf. Follow the numbers."]}</Prose>
    <Sharing />
    <Prose>
      {[
        "Ann's number changes at once, each time. Her app doesn't ask the server first. It changes its own copy, and puts what she did in a queue. When she's offline, the queue waits.",
        "Now look at what goes to the server. It isn't the new number, it's what she did: one mug less. While Ann was offline, both apps said 18, and both had seen only one of the two sales. If Ann's app had sent 18, one sale would be lost. It sent `-1`, so the server got to 17, and then everybody did.",
        "In an app, you write this with `defineSync`. The queue is saved on the computer, so it's still there after a restart.",
      ]}
    </Prose>
  </Section>
);

export const Labels = () => (
  <Section title="One label for everyone">
    <Prose>{["You look at a window and see a button. A screen reader needs its name. An agent needs text. Do you have to write all three?"]}</Prose>
    <Readers />
    <Prose>{["You write one label, and each reader gets it in its own form. Press the button here, then look at the counter in \"Managing state\". It's the same state, so it has the same count."]}</Prose>
  </Section>
);

export const Limits = () => (
  <Section title="Where it stops">
    <Prose>{["Some things still don't work this way, and you should know them before you start."]}</Prose>
    <Rule title="Some updates wait for a restart">{["An update that changes Bun, or the messages between the two processes, starts the next time that someone opens the app."]}</Rule>
    <Rule title="You build on each system">{["`doomed` makes an executable for the system that it runs on. To publish for macOS and Linux, you publish from both."]}</Rule>
    <Rule title="An app can't run code from text">{["The executable has only machine code in it, so there's no `eval`."]}</Rule>
    <Rule title="You can't use CSS">{["Colors, spaces and sizes come from the design of the app. If people can't read a text on its background, `doomed check` says so."]}</Rule>
    <Prose>{["That's Doomed: a window that is a view of the state, and two processes, so that you can change the view and keep the state. This page is a Doomed app too, built for the browser. Its code is in `examples/explainer`."]}</Prose>
  </Section>
);
