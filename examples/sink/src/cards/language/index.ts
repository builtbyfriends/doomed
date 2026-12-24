import type { Tile } from "../../types";
import { Announce } from "./announce";
import { CityMap } from "./city-map";
import { CitySearch } from "./city-search";
import { Departure } from "./departure";
import { Keyboard } from "./keyboard";
import { Nights } from "./nights";
import { NumberFormats } from "./number-formats";
import { ParseDate } from "./parse-date";
import { Phrasebook } from "./phrasebook";
import { Rating } from "./rating";
import { SchemeScope } from "./scheme-scope";
import { Seats } from "./seats";
import { Sheet } from "./sheet";
import { Shortcuts } from "./shortcuts";
import { Stay } from "./stay";
import { Stops } from "./stops";
import { Typeahead } from "./typeahead";
import { Weeks } from "./weeks";
import { Words } from "./words";

export const tiles: Tile[] = [
  { id: "language-city-search", title: "Find any city.", blurb: "Ranked as you type, matches marked, accents ignored.", size: "large", Demo: CitySearch },
  { id: "language-typeahead", title: "Type to jump.", blurb: "Letters find the currency.", tone: "paper", Demo: Typeahead },
  { id: "language-number-format", title: "Pick a format.", blurb: "Arrows move, Tab leaves the group.", Demo: NumberFormats },
  { id: "language-seats", title: "Choose a seat.", blurb: "A keyboard grid that skips taken seats.", size: "tall", tone: "blueprint", Demo: Seats },
  { id: "language-sheet", title: "Copy a block.", blurb: "Shift-select cells, paste back as rows.", size: "wide", Demo: Sheet },
  { id: "language-stay", title: "Book the stay.", blurb: "A two-month range with a live night count.", size: "wide", tone: "sky", Demo: Stay },
  { id: "language-departure", title: "Type or pick.", blurb: "Swiss date order, calendar on demand.", Demo: Departure },
  { id: "language-parse-date", title: "Same digits, new date.", blurb: "Each locale reads its own order.", tone: "paper", Demo: ParseDate },
  { id: "language-weeks", title: "Weeks start elsewhere.", blurb: "One month, three local grids.", tone: "sage", Demo: Weeks },
  { id: "language-nights", title: "Count the days.", blurb: "A stepper primitive doing date math.", tone: "signal", Demo: Nights },
  { id: "language-rating", title: "Rate the ryokan.", blurb: "Stars built from scratch.", tone: "butter", Demo: Rating },
  { id: "language-map", title: "Arrows follow the map.", blurb: "The nearest city that way wins.", tone: "paper", Demo: CityMap },
  { id: "language-keyboard", title: "Keys by position.", blurb: "Up from B lands where it looks.", tone: "ink", Demo: Keyboard },
  { id: "language-stops", title: "Delete, stay put.", blurb: "Focus lands on the next stop.", Demo: Stops },
  { id: "language-words", title: "Focus follows.", blurb: "Move a word, keep your place.", tone: "paper", Demo: Words },
  { id: "language-shortcuts", title: "Shortcuts per platform.", blurb: "⌘ on a Mac, Ctrl elsewhere.", Demo: Shortcuts },
  { id: "language-announce", title: "Heard, not seen.", blurb: "What a screen reader is told.", tone: "ink", Demo: Announce },
  { id: "language-phrasebook", title: "Read right to left.", blurb: "Arrows follow each language's direction.", tone: "paper", Demo: Phrasebook },
  { id: "language-scheme", title: "Light, dark or auto.", blurb: "One tile's scheme, remembered here.", Demo: SchemeScope },
];
