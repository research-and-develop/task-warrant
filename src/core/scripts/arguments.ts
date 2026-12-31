/** The values that somebody chose for the arguments of a script, checked against what it allows. */
import { integer, object, oneOf, type Schema, string } from '../../kit/schema/index.ts';
import { type Argument, type Header, PLAIN_NAME } from './header.ts';

export type ArgumentValues = Readonly<Record<string, string | number>>;

/** All of them, and no other. */
export function argumentsOf({ args, secrets }: Header): Schema<ArgumentValues> {
  return object(Object.fromEntries(args.map((argument) => [argument.name, schemaOf(argument, secrets)])));
}

function schemaOf(argument: Argument, secrets: readonly string[]): Schema<string | number> {
  switch (argument.kind) {
    case 'number':
      return integer({ min: argument.min, max: argument.max });
    case 'one-of':
      return oneOf(...argument.words);
    case 'name':
      return string({ maxLength: 100, pattern: nameWithout(secrets), description: 'letters, digits, "_" and "-", beginning with a letter, and not the name of a secret or an argument of the script' });
  }
}

/** Where Bash reckons, it takes such a name for the value of the variable, and its error would show a part of a secret. */
const nameWithout = (secrets: readonly string[]): string => `^(?!(?:${[...secrets, 'ARG_.*', 'TWARRANT_.*'].join('|')})$)${PLAIN_NAME.source.slice(1)}`;
