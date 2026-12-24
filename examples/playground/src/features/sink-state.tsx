// Interactive state backing the editorial Bento Showcase ("Sink") cards.
import { feature, flag, list, number, text } from "doomed";

export const SinkState = feature("sink-state", {
  state: {
    // Now playing
    activeTrack: text("undertow"),
    playing: flag(true),
    progress: number(31),
    // Wire the flow
    activeNode: text("brief"),
    zoom: number(100),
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
    undoCount: number(3),
    redoCount: number(0),
  },
  actions: {
    pickTrack: { input: { id: text() }, run: (s, { id }) => { s.activeTrack = id; s.progress = 31; s.playing = true; } },
    togglePlay: { run: (s) => { s.playing = !s.playing; } },
    nudgeProgress: { input: { v: number() }, run: (s, { v }) => { s.progress = Math.max(0, Math.min(100, v)); } },
    pickNode: { input: { id: text() }, run: (s, { id }) => { s.activeNode = id; } },
    setZoom: { input: { z: number() }, run: (s, { z }) => { s.zoom = Math.max(60, Math.min(160, z)); } },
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
        s.note = v;
        s.undoCount = Math.min(9, s.undoCount + 1);
      },
    },
    undoNote: {
      run: (s) => {
        if (s.undoCount <= 0) return;
        s.undoCount--;
        s.redoCount++;
        s.note = "Water the ferns, return the library books";
      },
    },
    redoNote: {
      run: (s) => {
        if (s.redoCount <= 0) return;
        s.redoCount--;
        s.undoCount++;
        s.note = "Water the ferns, return the library books, buy oat milk";
      },
    },
  },
  checks: {
    "zoom stays bounded": (s) => s.zoom >= 60 && s.zoom <= 160,
    "members stay positive": (s) => s.memberCount >= 1,
  },
  view: () => null,
});
