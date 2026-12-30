import type { Clock } from '../core/jobs/waiting.ts';
import type { Notice } from './notice.ts';

/** The port: one way to reach a person. It resolves when it is ready for the next one. */
export type Tell = (notice: Notice) => Promise<void>;

export interface Following {
  /** What is new since it was asked last. */
  next(): readonly Notice[];
  readonly tell: Tell;
  readonly clock: Clock;
  /** Nobody is there any more. */
  isOver(): boolean;
}

const LOOK_MS = 2_000;

/** While the channel is slow or fails, nothing is looked at: the log keeps it, and the next look sums it up. */
export async function follow({ next, tell, clock, isOver }: Following): Promise<void> {
  const left: Notice[] = [];
  while (!isOver()) {
    if (left.length === 0) left.push(...next());
    await deliver(left, tell, isOver);
    if (!isOver()) await new Promise<void>((resolve) => void clock.after(LOOK_MS, resolve));
  }
}

/** In order. One that didn't get through stays the first. */
async function deliver(left: Notice[], tell: Tell, isOver: () => boolean): Promise<void> {
  for (const notice of [...left]) {
    if (isOver()) return;
    try {
      await tell(notice);
    } catch {
      return;
    }
    left.shift();
  }
}
