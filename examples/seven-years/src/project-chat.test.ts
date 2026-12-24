import { test } from "doomed/test";

test("renders the 3-pane Launch Pad layout with chat, cards, and tree sub-cards", (app) => {
  app.sees("Launch Pad");
  app.sees("Where are we on streaks? I want it out this week.");
  app.sees("LP-14 Merge the deep link fix into main");
  app.sees("LP-12 Keep cards open after reload");
  app.sees("LP-15 Streak reminder at 8 PM");
  app.sees("LP-16 Weekly streak summary email");
  app.sees("Needs you (2)");
  app.sees("Done (9)");
  app.disabled("Send message");
});

test("merging LP-14 moves it to Done and updates badge counts", (app) => {
  app.press("Merge LP-14");
  app.sees("Merged LP-14 into main");
  app.sees("Needs you (1)");
  app.sees("Done (10)");
  app.disabled("Merged LP-14");
});

test("expanding Done reveals completed cards and switching to Pull requests works", (app) => {
  app.press("Done (9)");
  app.sees("LP-13 Streak counter on the habit row");
  app.press("Pull requests");
  app.sees("Fix the deep link on reload");
});

test("See the empty states opens Pixel's options and composer sends a follow-up", (app) => {
  app.press("See the empty states");
  app.sees("Option 2 · Starter template");
  app.press("Option 2 · Starter template");
  app.type("Ask Launch Pad or start a card", "Ship option 2 today");
  app.enabled("Send message");
  app.press("Send message");
  app.sees("Ship option 2 today");
});

test("search and the bot filter narrow the cards", (app) => {
  app.press("Search cards");
  app.type("Find a card", "csv");
  app.sees("LP-7 Import habits from a CSV");
  app.sees("Needs you (0)");
  app.press("Search cards");
  app.sees("Needs you (2)");
  app.sees("LP-16 Weekly streak summary email");
  app.press("Only cards with a bot");
  app.seesNo("LP-16 Weekly streak summary email");
  app.sees("LP-15 Streak reminder at 8 PM");
});

test("Invite copies a link, and the board can go away and come back", (app) => {
  app.press("Invite");
  app.sees("Invite link copied");
  app.press("Toggle board pane");
  app.seesNo("Needs you (2)");
  app.press("Chat options");
  app.press("Show the board");
  app.sees("Needs you (2)");
});
