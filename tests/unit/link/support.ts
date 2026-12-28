/** Two ends of a connection in memory. Like a real one, each side hears the other a moment later. */
import type { Bytes, BytesEvents, Connect } from '../../../src/link/index.ts';

export interface Wire {
  /** Cuts it, as a crash does. */
  cut(): void;
  /** From now on nothing gets through in either direction, and nobody is told. */
  freeze(): void;
  isOpen(): boolean;
  readonly toService: string[];
  readonly toCaller: string[];
}

/** `connect` for a caller, and the wires it made so far. `serve` is the service's end. */
export function inMemory(serve: (bytes: Bytes) => BytesEvents): { readonly connect: Connect; readonly wires: Wire[] } {
  const wires: Wire[] = [];
  const connect: Connect = (caller) => {
    let isOpen = true;
    let isFrozen = false;
    const [toService, toCaller]: [string[], string[]] = [[], []];
    const cut = () => {
      if (!isOpen) return;
      isOpen = false;
      queueMicrotask(() => { caller.closed(); service?.closed(); });
    };
    const towards = (log: string[], deliver: (chunk: Uint8Array) => void) => (chunk: Uint8Array): Promise<void> => {
      if (!isOpen) return Promise.reject(new Error('closed'));
      if (isFrozen) return Promise.resolve();
      log.push(Buffer.from(chunk).toString());
      queueMicrotask(() => { deliver(chunk); });
      return Promise.resolve();
    };
    // What was written before closing still arrives.
    const end = () => { queueMicrotask(cut); };
    // The real service hears of a caller only with its first bytes.
    let service: BytesEvents | null = null;
    const answers: Bytes = { write: towards(toCaller, (chunk) => { caller.bytes(chunk); }), close: end };
    wires.push({ cut, freeze: () => { isFrozen = true; }, isOpen: () => isOpen, toService, toCaller });
    return Promise.resolve({ ok: true, channel: { write: towards(toService, (chunk) => { service ??= serve(answers); service.bytes(chunk); }), close: end } });
  };
  return { connect, wires };
}
