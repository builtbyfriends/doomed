// What is drawn behind the content of a `Surface` or a `Stack`.
import type { Size } from "@doomed/window";
import type { Drawing } from "./feature";

export type DrawBackdrop = (size: Size) => readonly Drawing[];

/**
 * Stays the same object while its element is on the screen, and gets the function of each new view.
 * So a backdrop can move without a new layout of what is in front of it.
 */
export class Backdrop {
  private held: { width: number; height: number; drawings: readonly Drawing[] } | undefined;
  private problem: string | undefined;

  constructor(private draw: DrawBackdrop) {}

  copy(): Backdrop {
    return new Backdrop(this.draw);
  }

  /** Draws what a newer one does from now on. */
  follow(newer: Backdrop): this {
    this.draw = newer.draw;
    return this;
  }

  /** With `isStill`, for people who don't want movement, it only changes with its size. Without `onError`, errors are thrown. */
  drawings({ width, height }: Size, isStill: boolean, onError?: (error: unknown) => void): readonly Drawing[] {
    if (!isStill) this.held = undefined;
    else if (this.held?.width === width && this.held.height === height) return this.held.drawings;
    try {
      const drawings = this.draw({ width, height });
      if (isStill) this.held = { width, height, drawings };
      this.problem = undefined;
      return drawings;
    } catch (error) {
      if (!onError) throw error;
      // It can fail again at each refresh of the display.
      const problem = String(error);
      if (problem !== this.problem) onError(error);
      this.problem = problem;
      return [];
    }
  }
}
