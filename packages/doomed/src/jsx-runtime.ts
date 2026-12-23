// What TypeScript turns JSX into, with "jsxImportSource": "doomed".
import type { Element as DoomedElement } from "./ui/feature";

export const Fragment = "fragment";
export function jsx(type: any, props: any, key?: string | number): DoomedElement {
  // TypeScript made this object only for this call, and a long list has many.
  if (key !== undefined) props.key = key;
  return { type, props };
}
export const jsxs = jsx;
export const jsxDEV = jsx;

export namespace JSX {
  export type Element = DoomedElement;
  export type ElementType = (props: any) => any;
  export interface ElementChildrenAttribute {
    children: {};
  }
  export interface IntrinsicAttributes {
    key?: string | number;
  }
}
