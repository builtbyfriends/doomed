// Which part of something larger a drawing shows, such as a map. A `View` can be in an app's state.
export interface View {
  /** Where the content's own top left is in the drawing. */
  x: number;
  y: number;
  zoom: number;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ZoomLimits {
  min?: number;
  max?: number;
}

const clamp = (value: number, { min = 0.1, max = 4 }: ZoomLimits) => Math.max(min, Math.min(max, value));

/** A point of the drawing, in the numbers of the content. */
export const toContent = (view: View, point: { x: number; y: number }) => ({ x: (point.x - view.x) / view.zoom, y: (point.y - view.y) / view.zoom });

/** Where the drawing shows a box of the content. */
export const inView = (view: View, box: Box): Box => ({ x: view.x + box.x * view.zoom, y: view.y + box.y * view.zoom, width: box.width * view.zoom, height: box.height * view.zoom });

/** Zooms so that what is at `point` stays there. More than 1 is closer. */
export function zoomView(view: View, by: number, point: { x: number; y: number }, limits: ZoomLimits = {}): View {
  const zoom = clamp(view.zoom * by, limits);
  const at = toContent(view, point);
  return { zoom, x: point.x - at.x * zoom, y: point.y - at.y * zoom };
}

/** What a wheel or a pinch does: it moves the content, or zooms at the pointer. Give it the event of `Pad.onWheel`. */
export const wheelView = (view: View, event: { x: number; y: number; dx: number; dy: number; zoom: number }, limits?: ZoomLimits): View =>
  event.zoom === 1 ? { ...view, x: view.x + event.dx, y: view.y + event.dy } : zoomView(view, event.zoom, event, limits);

/** Shows all of a box of the content, in the middle. */
export function fitView(box: Box, size: { width: number; height: number }, { padding = 32, ...limits }: ZoomLimits & { padding?: number } = {}): View {
  const zoom = clamp(Math.min((size.width - 2 * padding) / Math.max(1, box.width), (size.height - 2 * padding) / Math.max(1, box.height)), { max: 1, ...limits });
  return { zoom, x: size.width / 2 - (box.x + box.width / 2) * zoom, y: size.height / 2 - (box.y + box.height / 2) * zoom };
}

/** Moves only as far as it takes to show a box of the content, such as the one that got the focus. */
export function revealView(view: View, box: Box, size: { width: number; height: number }, padding = 24): View {
  const shown = inView(view, box);
  const shift = (start: number, length: number, room: number) =>
    length > room - 2 * padding ? room / 2 - start - length / 2 : start < padding ? padding - start : start + length > room - padding ? room - padding - start - length : 0;
  return { ...view, x: view.x + shift(shown.x, shown.width, size.width), y: view.y + shift(shown.y, shown.height, size.height) };
}
