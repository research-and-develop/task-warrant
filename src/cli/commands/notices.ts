import { AuditProblem, readNews } from '../../audit/index.ts';
import { findAuditFile, findFolder, LocalProblem } from '../../local/index.ts';
import { follow, type Notice, Watch } from '../../notices/index.ts';
import { systemClock } from '../clock.ts';
import type { CliCommand } from '../command.ts';
import { EXIT } from '../exit-code.ts';
import type { CliIo } from '../io.ts';
import { jsonLine } from '../json-line.ts';
import { noticeText } from '../notice-text.ts';
import { dataFolder, dataOption, flag, numberOption, timeOption } from '../options.ts';

const WEEK_MS = 7 * 24 * 60 * 60_000;
const RING_MS = 60_000;

/** Public: contracts/v1/notices.md. Reads the log by itself, so nothing here can hold up the service. */
export const notices: CliCommand = {
  name: 'notices',
  summary: 'show what you should know of; --follow waits for more',
  options: { follow: { type: 'boolean' }, last: { type: 'string' }, since: { type: 'string' }, json: { type: 'boolean' }, ...dataOption },
  async run({ io, options }) {
    const [data, asJson, follows] = [dataFolder(options), flag(options, 'json'), flag(options, 'follow')];
    const wanted = { last: numberOption(options, 'last', { min: 1, max: 1_000 }) ?? 20, since: timeOption(options, 'since') ?? Date.now() - WEEK_MS };
    const print = (notice: Notice) => {
      io.out(asJson ? jsonLine(notice) : noticeText(notice));
    };
    const watch = new Watch({
      look(question) {
        const file = fileIn(data);
        return file === null ? null : readNews(file, question);
      },
      now: () => Date.now(),
      elapsed: () => systemClock.now(),
    });
    try {
      const before = watch.begin(wanted);
      for (const notice of before) print(notice);
      if (before.length === 0 && !asJson) io.out('nothing to tell');
    } catch (error) {
      if (!(error instanceof AuditProblem)) throw error;
      io.err(`twarrant notices: ${error.message}`);
      return EXIT.failed;
    }
    if (!follows) return EXIT.ok;
    if (!asJson) io.out('Waiting for new ones. Ctrl+C stops it.');
    const ring = bell(io, asJson);
    await follow({
      next: () => watch.next(wanted),
      async tell(notice) {
        print(notice);
        ring(notice);
      },
      clock: systemClock,
      isOver: () => io.isUnread(),
    });
    return EXIT.ok;
  },
};

/** A folder in disorder is a log that can't be read: an error at the start, and later something to tell. */
function fileIn(data: string | undefined): string | null {
  try {
    const folder = findFolder(data);
    return folder === null ? null : findAuditFile(folder);
  } catch (error) {
    throw error instanceof LocalProblem ? new AuditProblem(error.message) : error;
  }
}

/** For what is important, and never all the time. A program that reads JSON hears nothing. */
function bell(io: CliIo, asJson: boolean): (notice: Notice) => void {
  let last = Number.NEGATIVE_INFINITY;
  return ({ important }) => {
    if (asJson || !important || systemClock.now() - last < RING_MS) return;
    last = systemClock.now();
    io.ring();
  };
}
