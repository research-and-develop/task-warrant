import type { CliCommand, CommandCall } from '../command.ts';
import { handOver } from '../new-factor.ts';
import { dataOption, UsageProblem } from '../options.ts';
import { answerTo, confirmStop, LEFT, type Session, signIn, Stopped, stopped, withPerson } from '../signing-in.ts';

async function renew(session: Session): Promise<string> {
  const { desk, signed } = await signIn(session, 'second-factor');
  await confirmStop(session, signed);
  const begun = await desk.ask('new_factor', {});
  if (begun.status !== 'secret') throw stopped(begun.status);
  await handOver(session.terminal, desk, begun.secret);
  return 'The new second factor counts. The old one and its recovery codes don\'t any more, and everything is locked.';
}

async function turnOff(session: Session): Promise<string> {
  if (session.summary.second_factor === 'off' && session.summary.sign_in === 'ready') throw new Stopped('it is off already');
  const { desk, signed } = await signIn(session, 'second-factor');
  await confirmStop(session, signed);
  session.terminal.say('Without it, whoever knows the password can unlock.');
  if ((await answerTo(session.terminal, 'Type "off" to turn it off: ')).trim() !== 'off') throw new Stopped(LEFT);
  const changed = await desk.ask('factor_off', {});
  if (changed.status !== 'done') throw stopped(changed.status);
  return 'The second factor is off, and everything is locked. "twarrant second-factor new" turns it on again.';
}

/** Public: contracts/v1/service.md. */
export const secondFactor: CliCommand = {
  name: 'second-factor',
  summary: 'move it to a new phone with new recovery codes, or turn it off; this also locks',
  takes: '<new|off>',
  options: dataOption,
  run(call: CommandCall) {
    const [what, ...more] = call.args;
    if ((what !== 'new' && what !== 'off') || more.length > 0) throw new UsageProblem('say what to do: new or off');
    return withPerson('twarrant second-factor', call, what === 'new' ? renew : turnOff);
  },
};
