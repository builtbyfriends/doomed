// What TypeScript turns JSX into, with "jsxImportSource": "doomed".
import type { Element as DoomedElement } from "./ui/feature";

export const Fragment = "fragment";
export const jsx = (type: any, props: any, key?: string | number): DoomedElement => ({ type, props: key === undefined ? props : { ...props, key } });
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
