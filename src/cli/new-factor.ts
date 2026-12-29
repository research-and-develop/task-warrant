/** The part that `setup` and `second-factor new` share: a secret goes to an app, and both parts are shown to have arrived. */
import { qrCode, type Squares } from '../kit/qr/index.ts';
import type { FarDesk } from '../link/index.ts';
import { computerName } from '../local/index.ts';
import { answerTo, QUESTIONS, stopped, tooOften } from './signing-in.ts';
import type { Terminal } from './terminal.ts';

/** Lines below the picture in a window of 80 columns: the secret takes two, and the question one. */
const BELOW = 3;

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
    showSecret(terminal, secret);
    if (wrong) terminal.say('That was wrong. If it stays so, compare the clocks of both devices.');
    const confirmed = await desk.ask('confirm_app', { code: await answerTo(terminal, 'The code that the app shows now: ') });
    if (confirmed.status === 'recovery') return confirmed.codes;
    if (confirmed.status !== 'wrong') throw stopped(confirmed.status);
    wrong = true;
  }
  throw tooOften();
}

function showSecret(terminal: Terminal, secret: string): void {
  terminal.aside();
  const code = qrCode(`otpauth://totp/TaskWarrant:${computerName()}?secret=${secret}&issuer=TaskWarrant`);
  const picture = code === null ? [] : halfRows(code, fitting(code.length, terminal));
  if (picture.length === 0) terminal.say('This window is too small for the QR code. Make it larger and begin again, or type the secret.');
  terminal.draw(picture);
  terminal.say(`Scan it with your authenticator app, or type this secret there: ${secret.replaceAll(/(.{4})(?=.)/g, '$1 ')}`);
}

/** The light border around it: four squares by the standard, two still work, and null means that it doesn't fit. */
const fitting = (size: number, { rows, columns }: Terminal): number | null =>
  [4, 2].find((border) => size + 2 * border <= columns && Math.ceil((size + 2 * border) / 2) + BELOW <= rows) ?? null;

/** Two rows of squares in one row of text, because a character is twice as high as it is wide. */
export function halfRows(code: Squares, border: number | null): readonly string[] {
  if (border === null) return [];
  const width = code.length + 2 * border;
  const isDark = (row: number, column: number) => code[row - border]?.[column - border] === true;
  return Array.from({ length: Math.ceil(width / 2) }, (_, half) =>
    Array.from({ length: width }, (_square, column) => {
      const [upper, lower] = [isDark(2 * half, column), isDark(2 * half + 1, column)];
      return upper ? (lower ? '█' : '▀') : lower ? '▄' : ' ';
    }).join(''),
  );
}
