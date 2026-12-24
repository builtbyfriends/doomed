// Interactive state backing the editorial Bento Showcase ("Sink") cards.
import { feature, flag, list, number, text } from "doomed";

export const SinkState = feature("sink-state", {
  state: {
    // Choose your cabin
    cabin: text("premium"),
    // Helix team
    inviteOpen: flag(false),
    inviteEmail: text(""),
    memberCount: number(7),
    // 10,000 tracks
    trackScroll: number(0),
    // Rank the layers
    layers: {
      ...list(text()),
      first: ["Sale headline", "Product shot", "Price badge", "Gradient fill"],
    },
    // Cove survey
    surveyFolder: text("field-logs"),
    surveySplit: number(142),
    // Type to jump + Before Saturday
    currency: text("ARS"),
    note: text("Water the ferns, return the library books, buy oat milk"),
    // What the note was before each change, and what Undo took back.
    notesBefore: { ...list(text()), first: ["Water the ferns", "Water the ferns, return the library books"] },
    notesAfter: list(text()),
  },
  actions: {
    setCabin: { input: { v: text() }, run: (s, { v }) => { s.cabin = v; } },
    setInviteOpen: { input: { v: flag() }, run: (s, { v }) => { s.inviteOpen = v; } },
    setInviteEmail: { input: { v: text() }, run: (s, { v }) => { s.inviteEmail = v; } },
    sendInvite: {
      run: (s) => {
        if (s.inviteEmail.trim()) s.memberCount++;
        s.inviteEmail = "";
        s.inviteOpen = false;
      },
    },
    setTrackScroll: { input: { top: number() }, run: (s, { top }) => { s.trackScroll = Math.max(0, top); } },
    jumpTracks: {
      run: (s) => {
        const stops = [0, 1420 * 44, 4812 * 44, 8390 * 44];
        const nextIdx = (stops.findIndex((p) => Math.abs(p - s.trackScroll) < 80) + 1) % stops.length;
        s.trackScroll = stops[nextIdx]!;
      },
    },
    setLayers: { input: { items: list(text()) }, run: (s, { items }) => { s.layers = items; } },
    setSurveyFolder: { input: { id: text() }, run: (s, { id }) => { s.surveyFolder = id; } },
    setSurveySplit: { input: { w: number() }, run: (s, { w }) => { s.surveySplit = Math.max(120, Math.min(200, w)); } },
    setCurrency: { input: { id: text() }, run: (s, { id }) => { s.currency = id; } },
    setNote: {
      input: { v: text() },
      run: (s, { v }) => {
        if (v === s.note) return;
        s.notesBefore = [...s.notesBefore, s.note].slice(-99);
        s.notesAfter = [];
        s.note = v;
      },
    },
    undoNote: {
      run: (s) => {
        const note = s.notesBefore.at(-1);
        if (note === undefined) return;
        s.notesBefore = s.notesBefore.slice(0, -1);
        s.notesAfter = [...s.notesAfter, s.note];
        s.note = note;
      },
    },
    redoNote: {
      run: (s) => {
        const note = s.notesAfter.at(-1);
        if (note === undefined) return;
        s.notesAfter = s.notesAfter.slice(0, -1);
        s.notesBefore = [...s.notesBefore, s.note];
        s.note = note;
      },
    },
  },
  checks: {
    "members stay positive": (s) => s.memberCount >= 1,
  },
  view: () => null,
});
