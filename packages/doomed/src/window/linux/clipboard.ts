// Copies and pastes text on X11, where the app that copied keeps the text and gives it to each app that asks.
import { dlopen, FFIType, JSCallback, toArrayBuffer, type Pointer } from "bun:ffi";

const id = FFIType.u64_fast;
const { symbols: x11 } = dlopen("libX11.so.6", {
  XInternAtom: { args: ["ptr", "ptr", "bool"], returns: id },
  XSetSelectionOwner: { args: ["ptr", id, id, id], returns: "i32" },
  XConvertSelection: { args: ["ptr", id, id, id, id, id], returns: "i32" },
  XChangeProperty: { args: ["ptr", id, id, id, "i32", "i32", "ptr", "i32"], returns: "i32" },
  XDeleteProperty: { args: ["ptr", id, id], returns: "i32" },
  XGetWindowProperty: { args: ["ptr", id, id, "i64", "i64", "bool", id, "ptr", "ptr", "ptr", "ptr", "ptr"], returns: "i32" },
  XSendEvent: { args: ["ptr", id, "bool", "i64", "ptr"], returns: "i32" },
  XExtendedMaxRequestSize: { args: ["ptr"], returns: "i64" },
  XSetErrorHandler: { args: ["ptr"], returns: "ptr" },
  XFree: { args: ["ptr"], returns: "i32" },
  XSync: { args: ["ptr", "bool"], returns: "i32" },
  XFlush: { args: ["ptr"], returns: "i32" },
});

// Event types and values from the Xlib headers.
const PROPERTY_NOTIFY = 28;
const SELECTION_CLEAR = 29;
const SELECTION_REQUEST = 30;
const SELECTION_NOTIFY = 31;
const EVENT_BYTES = 192;
const NEW_VALUE = 0;
const NOW = 0;
const NONE = 0;
const ANY_TYPE = 0;
const REPLACE = 0;
const XA_ATOM = 4;
/** Latin-1 text, for old apps. */
const XA_STRING = 31;
const WHOLE = 0x1fffffff;

/** Without this, Xlib ends the app when another app that asked for the text is gone. */
const errorHandler = new JSCallback(() => 0, { args: ["ptr", "ptr"], returns: "i32" });

export class Clipboard {
  private copied: string | undefined;
  /** Another app sends a long text in parts. */
  private parts: Buffer[] | undefined;
  private readonly clipboard: number;
  private readonly utf8: number;
  private readonly plain: number;
  private readonly targets: number;
  private readonly incremental: number;
  private readonly inbox: number;

  constructor(
    private readonly display: Pointer,
    private readonly window: number,
    private readonly onPaste: (text: string) => void,
  ) {
    this.clipboard = this.atom("CLIPBOARD");
    this.utf8 = this.atom("UTF8_STRING");
    this.plain = this.atom("text/plain;charset=utf-8");
    this.targets = this.atom("TARGETS");
    this.incremental = this.atom("INCR");
    this.inbox = this.atom("DOOMED_PASTE");
    x11.XSetErrorHandler(errorHandler.ptr);
  }

  private atom(name: string): number {
    return Number(x11.XInternAtom(this.display, Buffer.from(`${name}\0`), false));
  }

  copy(text: string): void {
    this.copied = text;
    x11.XSetSelectionOwner(this.display, this.clipboard, this.window, NOW);
    // Waits for the server, so that who pastes next gets this text.
    x11.XSync(this.display, false);
  }

  /** The text comes later, as an event. */
  paste(): void {
    this.parts = undefined;
    x11.XConvertSelection(this.display, this.clipboard, this.utf8, this.inbox, this.window, NOW);
    x11.XFlush(this.display);
  }

  /** Takes the events that are about the clipboard. */
  handle(event: Buffer): void {
    const idAt = (offset: number) => Number(event.readBigUInt64LE(offset));
    switch (event.readInt32LE(0)) {
      case SELECTION_REQUEST:
        this.answer(event);
        break;
      case SELECTION_CLEAR:
        this.copied = undefined;
        break;
      case SELECTION_NOTIFY: {
        if (idAt(56) === NONE) break;
        const { type, bytes } = this.read();
        if (type === this.incremental) this.parts = [];
        else this.onPaste(bytes.toString("utf8"));
        break;
      }
      case PROPERTY_NOTIFY: {
        if (!this.parts || idAt(40) !== this.inbox || event.readInt32LE(56) !== NEW_VALUE) break;
        const { bytes } = this.read();
        if (bytes.length > 0) {
          this.parts.push(bytes);
          break;
        }
        const text = Buffer.concat(this.parts).toString("utf8");
        this.parts = undefined;
        this.onPaste(text);
      }
    }
  }

  /** Takes what another app put into this window. Deleting it asks for the next part. */
  private read(): { type: number; bytes: Buffer } {
    const [type, format, count, after, data] = [new BigUint64Array(1), new Int32Array(1), new BigUint64Array(1), new BigUint64Array(1), new BigUint64Array(1)];
    x11.XGetWindowProperty(this.display, this.window, this.inbox, 0, WHOLE, true, ANY_TYPE, type, format, count, after, data);
    const at = Number(data[0]) as Pointer;
    const length = format[0] === 8 ? Number(count[0]) : 0;
    const bytes = at && length > 0 ? Buffer.from(new Uint8Array(toArrayBuffer(at, 0, length))) : Buffer.alloc(0);
    if (at) x11.XFree(at);
    return { type: Number(type[0]), bytes };
  }

  private answer(request: Buffer): void {
    const [requestor, selection, target] = [40, 48, 56].map((offset) => request.readBigUInt64LE(offset)) as [bigint, bigint, bigint];
    // Old apps don't name a property.
    const property = request.readBigUInt64LE(64) || target;
    const put = (type: number, format: 8 | 32, data: Uint8Array | BigUint64Array) =>
      void x11.XChangeProperty(this.display, Number(requestor), Number(property), type, format, REPLACE, data.length > 0 ? data : Buffer.alloc(1), data.length);
    let given = true;
    if (this.copied === undefined) given = false;
    else if (Number(target) === this.targets) put(XA_ATOM, 32, new BigUint64Array([this.targets, this.utf8, this.plain, XA_STRING].map(BigInt)));
    else if (Number(target) === this.utf8 || Number(target) === this.plain || Number(target) === XA_STRING) {
      const text = Buffer.from(this.copied, Number(target) === XA_STRING ? "latin1" : "utf8");
      given = text.length < Number(x11.XExtendedMaxRequestSize(this.display)) * 4 - 100;
      if (given) put(Number(target), 8, text);
    } else given = false;
    const reply = Buffer.alloc(EVENT_BYTES);
    reply.writeInt32LE(SELECTION_NOTIFY, 0);
    reply.writeBigUInt64LE(requestor, 32);
    reply.writeBigUInt64LE(selection, 40);
    reply.writeBigUInt64LE(target, 48);
    reply.writeBigUInt64LE(given ? property : 0n, 56);
    request.copy(reply, 64, 72, 80);
    x11.XSendEvent(this.display, Number(requestor), false, 0, reply);
    x11.XFlush(this.display);
  }
}
