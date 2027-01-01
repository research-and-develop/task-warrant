/** `twarrant help scripts`: all that an agent needs to write a script, in one page of plain text. The whole standard: contracts/v1/scripts.md. */
import { KEYS, LANGUAGES, LIMITS } from '../core/scripts/header.ts';
import { MAX_SCRIPT_BYTES } from '../core/scripts/script.ts';

/** One that works. Tests check it and run it, so nobody copies a mistake from here. */
export const EXAMPLE = `#!/usr/bin/env bash
# twarrant: disk-report
# about: Which disks of this computer are fuller than a limit
# changes: nothing
# minutes: 2
# arg: limit number 1 100

set -euo pipefail
echo "Disks from $ARG_LIMIT % on:"
df -P | awk -v limit="$ARG_LIMIT" 'NR > 1 { used = $(NF - 1); sub("%", "", used); if (used + 0 >= limit + 0) print }'`;

/** The same for one that works on a server. */
export const LOGIN_EXAMPLE = `#!/usr/bin/env bash
# twarrant: restart-service
# about: Restart one service of a server, and say whether it runs again
# changes: restarts a service
# login: ssh
# arg: service name

set -euo pipefail
ssh "$TWARRANT_TARGET" "sudo -n timeout 60 systemctl restart '$ARG_SERVICE' && systemctl is-active '$ARG_SERVICE'"`;

/** For a server where sudo asks. */
export const SUDO_LINE = 'printf \'%s\\n\' "$SUDO_PASSWORD" | ssh "$TWARRANT_TARGET" \'sudo -S -p "" timeout 60 <command>\'';

/** What each key is for. A test compares them with those that count. */
const ABOUT_KEYS: Readonly<Record<(typeof KEYS)[number], string>> = {
  twarrant: 'the name: small letters, digits and "-". Always the first of these lines',
  about: `what it is for, at most ${LIMITS.text} characters`,
  changes: '"nothing" if it only reads, otherwise what it changes. Be honest: the user decides by this line',
  login: '"ssh", if it works on the target itself. Then: ssh "$TWARRANT_TARGET" <command>',
  minutes: `how long it may take, 1 to ${LIMITS.minutes}. Left out: one minute. After that it is stopped`,
  secret: `a variable that will hold a secret of the target, such as DB_PASSWORD. Up to ${LIMITS.each} lines`,
  arg: `something to choose at each run. Up to ${LIMITS.each} lines, each of one of these kinds:`,
  file: `another file that it uses, by its path below the script. Up to ${LIMITS.each} lines`,
};

const ARGUMENTS: readonly string[] = [
  'arg: limit number 1 100          a whole number between these two, from 0 on',
  `arg: kind one-of data logs       one of 2 to ${LIMITS.words} words`,
  'arg: service name                letters, digits, "_" and "-", beginning with a letter',
];

const ON_A_SERVER: readonly string[] = [
  '3. TO WORK ON A SERVER, add "login: ssh". Then "ssh" by the name of the target gets in: address, user and key',
  '   are set, and the script never sees the key. scp and sftp work the same way:',
  '',
  ...LOGIN_EXAMPLE.split('\n').map((line) => (line === '' ? '' : `   ${line}`)),
  '',
  '   - Exit code 255 means that ssh itself failed. Any other is that of the command on the server.',
  '   - Put "timeout 60" before what runs there: when the script is stopped, a command on the server may go on.',
  '     With sudo it stands behind sudo, as above.',
  '   - "sudo -n" asks for nothing. Where the server wants a password, add "secret: SUDO_PASSWORD", and write:',
  '',
  `     ${SUDO_LINE}`,
  '',
  '   - Hand over every other secret like that, through the input, and take it there with "read -r". Inside the',
  '     quotes of the command, everybody on that server could see it.',
  '',
];

const RULES: readonly string[] = [
  '4. KEEP TO THESE RULES.',
  '',
  '   - It can be stopped at any moment, and must be able to run again after that. Look first what is already',
  '     done. Write a file under another name, and rename it when it is complete.',
  '   - Leave nothing running: no "docker run -d", no scheduled task, no service that does its work later.',
  '   - A change that could cut off the login itself, such as one of SSH, the firewall or the network, has to take itself',
  '     back: let the server wait for a word from here after a second login, and undo it without that word. The script',
  '     secure-logins, which comes with TaskWarrant, shows how.',
  '   - Never print a secret, and never pass one on a command line. Those that TaskWarrant gave are hidden in',
  '     the output, but no others: leave out customer data, and passwords from configuration files.',
  '   - Agents see the exit code, the output and the errors, but of a long text only the beginning and the end.',
  '     So print little, and what helps to repair it. Exit with 0 only if it worked.',
  '   - One that only reads can run on many servers in one go. Then the agent sees each line once, with the servers that',
  '     printed it. So print the same words for the same thing, no date and no name of the server, and begin a line with',
  '     spaces if it belongs to the one above.',
  '   - Nobody can answer a question. Whatever has to be chosen is an "arg".',
  '   - Put "$ARG_…" in quotes. Never run what an argument names, and never reckon with a "name".',
  `   - Only text, UTF-8, at most ${MAX_SCRIPT_BYTES / 1024} KiB with all its files. No packages to install.`,
  '',
];

/** `command`: what to type for a command of ours, so that it can be copied. */
export function guide(command: (args: string) => string): readonly string[] {
  const width = Math.max(...KEYS.map((key) => key.length)) + 2;
  return [
    'HOW TO WRITE A SCRIPT FOR TASKWARRANT',
    '',
    'TaskWarrant runs scripts that the user has read and trusts, and gives them the secrets they need.',
    'You write the script, the user trusts it once, and then agents can run it. Never ask for a secret.',
    '',
    '1. LOOK FIRST. There may be one that does it, or nearly. Name the folder where the scripts are:',
    '',
    `   ${command('scripts <folder>')}`,
    '',
    '2. WRITE IT. One script does one thing, and says in its first lines what it is and needs:',
    '',
    ...EXAMPLE.split('\n').map((line) => (line === '' ? '' : `   ${line}`)),
    '',
    `   Line 1 names the language: ${LANGUAGES.join(', ')}. Then come these comments, in JavaScript`,
    '   with "//". The first empty line ends them, and all other comments come after it. twarrant, about and',
    '   changes are always needed:',
    '',
    ...KEYS.flatMap((key) => [`   ${key.padEnd(width)}${ABOUT_KEYS[key]}`, ...(key === 'arg' ? ARGUMENTS.map((line) => `   ${' '.repeat(width)}  ${line}`) : [])]),
    '',
    '   It runs on the computer of the user, and never by itself on the target: see 3. It finds in its environment:',
    '',
    '   TWARRANT_TARGET   the name of the target that the agent chose, such as web-01',
    '   ARG_LIMIT         the argument "limit". "my-kind" becomes ARG_MY_KIND',
    '   DB_PASSWORD       the secret of that name, for this target',
    '   HOME, TMPDIR      empty folders that are deleted afterwards',
    '   PATH              that of the user. Nothing else of theirs is there',
    '',
    '   No login of the user works in there. Whatever another connection needs, such as that to a database, is a',
    '   "secret" of the script, best in one, such as DB_URL. Say in a comment below what each has to hold.',
    '',
    ...ON_A_SERVER,
    ...RULES,
    ...lastSteps(command),
  ];
}

const lastSteps = (command: (args: string) => string): readonly string[] => [
  '5. TRY IT with made-up values, if it can do no harm where you are, and has no login. In Bash, on Windows that of Git:',
  '',
  '   TWARRANT_TARGET=web-01 ARG_LIMIT=80 bash disk-report.sh',
  '',
  '6. CHECK IT. This says what is wrong, and in which line. NEW and CHANGED are fine:',
  '',
  `   ${command('scripts <file or folder>')}`,
  '',
  '7. ASK THE USER TO TRUST IT. Only they can, in their own terminal. Give them this line with the full path:',
  '',
  `   ${command('trust <file or folder>')}`,
  '',
  '   Each later change needs that again. Until then the version that was trusted goes on running. It runs on each',
  '   server that has its secrets, and a login if it wants one. The user adds those, and types the values:',
  '',
  `   ${command('servers add <name> <user>@<address>')}`,
  `   ${command('secrets set <NAME> <server>...')}`,
  '',
  'For the AGENTS.md or CLAUDE.md of a repository with scripts:',
  '',
  `   Before you write or change a script, run: ${command('help scripts')}`,
];
