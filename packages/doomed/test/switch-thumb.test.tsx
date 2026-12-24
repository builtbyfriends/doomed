// The thumb of a switch that is on shows on its track, also when the accent is white.
import { expect, test } from "bun:test";
import { type Element, Switch } from "../src";

const shapesOf = (node: any): any[] => (node?.props?.shapes ? node.props.shapes : [node?.props?.children].flat().flatMap((child) => (child ? shapesOf(child) : [])));
const colors = (props: Partial<Parameters<typeof Switch>[0]>) => shapesOf(Switch({ label: "Wi-Fi", checked: true, onChange() {}, ...props }) as Element).map(({ color }) => color);

test("the thumb has the color that shows on the track", () => {
  expect(colors({})).toEqual(["accent", "onAccent"]);
  expect(colors({ color: "contrast" })).toEqual(["contrast", "onContrast"]);
  expect(colors({ color: "success" })).toEqual(["success", 0xffffff]);
  expect(colors({ checked: false })).toEqual(["borderStrong", 0xffffff]);
});
