/** The part that `setup` and `second-factor new` share: a secret goes to an app, and both parts are shown to have arrived. */
import { qrCode, type Squares } from '../kit/qr/index.ts';
import type { FarDesk } from '../link/index.ts';
import { computerName } from '../local/index.ts';
import { answerTo, QUESTIONS, stopped, tooOften } from './signing-in.ts';
import type { Terminal } from './terminal.ts';

/** The end of it. Until this returns, everything is as it was. */
export async function handOver(terminal: Terminal, desk: FarDesk, secret: string): Promise<void> {
  const codes = await recoveryCodes(terminal, desk, secret);
  terminal.aside();
  terminal.say('Recovery codes. Each works once instead of a code from the app. Keep them apart from your phone:');
  terminal.say('');
  for (const recovery of codes) terminal.say(`  ${recovery.replaceAll(/(.{4})(?=.)/g, '$1-')}`);
  terminal.say('');
  terminal.say('They are shown only now.');
  for (let tried = 0; tried < QUESTIONS; tried++) {
    const kept = await desk.ask('confirm_recovery', { code: await answerTo(terminal, 'When you have them, type one of them: ') });
    if (kept.status === 'done') return;
    if (kept.status !== 'wrong') throw stopped(kept.status);
    terminal.say('That is none of them.');
  }
  throw tooOften();
}

async function recoveryCodes(terminal: Terminal, desk: FarDesk, secret: string): Promise<readonly string[]> {
  let wrong = false;
  for (let tried = 0; tried < QUESTIONS; tried++) {
    // Again after a wrong code: more lines would push the top of the picture out, and it can't be scrolled back to.
    showSecret(terminal, secret, wrong ? ['', 'That was wrong. If it stays so, compare', 'the clocks of both devices.'] : []);
    wrong = false;
    const code = await answerTo(terminal, 'The code that the app shows now: ');
    // Enter alone draws it again, for a window that is larger now.
    if (code.trim() === '') continue;
    const confirmed = await desk.ask('confirm_app', { code });
    if (confirmed.status === 'recovery') return confirmed.codes;
    if (confirmed.status !== 'wrong') throw stopped(confirmed.status);
    wrong = true;
  }
  throw tooOften();
}

/** The text stands beside the picture, so that both fit into a window of 80 by 20. */
function showSecret(terminal: Terminal, secret: string, more: readonly string[]): void {
  const inFours = secret.replaceAll(/(.{4})(?=.)/g, '$1 ');
  const text = ['Scan it with your authenticator app, or', 'type this secret there:', '', inFours, ...more];
  terminal.aside();
  // Without the usual "&issuer=": apps take it from the name, and the code is a size smaller.
  const code = qrCode(`otpauth://totp/TaskWarrant:${computerName()}?secret=`, secret);
  const { rows, columns } = terminal;
  const wide = GAP + Math.max(...text.map(({ length }) => length));
  // Below it one row is for the question.
  const border = code === null ? undefined : BORDERS.find((width) => code.length + 2 * width + wide <= columns && pictureRows(code, width) + 1 <= rows);
  if (code !== null && border !== undefined) {
    terminal.draw(halfRows(code, border), text);
    return;
  }
  if (code !== null) {
    const [needsColumns, needsRows] = [code.length + 2 * SMALLEST + wide, pictureRows(code, SMALLEST) + 1];
    terminal.say(`This window is too small for the QR code: it has ${columns} columns and ${rows} rows, and needs ${needsColumns} and ${needsRows}.`);
    terminal.say('Make it larger and press Enter, or use the secret.');
  }
  for (const line of ['Type this secret into your authenticator app:', '', inFours, ...more]) terminal.say(line);
}

/** The light border around it. The standard wants four squares, for paper; on a screen less will do. */
const SMALLEST = 1;
const BORDERS = [2, SMALLEST];
const GAP = 2;
const pictureRows = (code: Squares, border: number): number => Math.ceil((code.length + 2 * border) / 2);

/** Two rows of squares in one row of text, because a character is twice as high as it is wide. */
export function halfRows(code: Squares, border: number): readonly string[] {
  const width = code.length + 2 * border;
  const isDark = (row: number, column: number) => code[row - border]?.[column - border] === true;
  return Array.from({ length: pictureRows(code, border) }, (_, half) =>
    Array.from({ length: width }, (_square, column) => {
      const [upper, lower] = [isDark(2 * half, column), isDark(2 * half + 1, column)];
      return upper ? (lower ? '█' : '▀') : lower ? '▄' : ' ';
    }).join(''),
  );
}
