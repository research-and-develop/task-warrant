/** All the variables that a script gets. It is made from nothing, so that none of the operator's own gets in by accident. */

export interface EnvironmentParts {
  readonly target: string;
  readonly args: Readonly<Record<string, string | number>>;
  readonly secrets: Readonly<Record<string, string>>;
  readonly path: string;
  /** Empty folders of this run. */
  readonly home: string;
  readonly temp: string;
  /** Null: not on Windows. */
  readonly systemRoot: string | null;
}

export const variableOf = (argument: string): string => `ARG_${argument.toUpperCase().replaceAll('-', '_')}`;

export function environmentOf({ target, args, secrets, path, home, temp, systemRoot }: EnvironmentParts): Readonly<Record<string, string>> {
  return {
    ...secrets,
    ...Object.fromEntries(Object.entries(args).map(([name, value]) => [variableOf(name), String(value)])),
    TWARRANT_TARGET: target,
    PATH: path,
    HOME: home,
    TMPDIR: temp,
    LANG: 'C.UTF-8',
    PYTHONUTF8: '1',
    TERM: 'dumb',
    // Git for Windows keeps the logins of the operator in Windows itself, and asks in a window for others. A script can name a way of its own.
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'credential.helper',
    GIT_CONFIG_VALUE_0: '',
    GIT_TERMINAL_PROMPT: '0',
    GCM_INTERACTIVE: 'never',
    ...(systemRoot === null ? {} : onWindows(home, temp, systemRoot, Object.keys(secrets))),
  };
}

/** Windows puts most of these back by itself when they are missing, with the folders and the name of the operator. */
const onWindows = (home: string, temp: string, systemRoot: string, secrets: readonly string[]): Readonly<Record<string, string>> => ({
  SystemRoot: systemRoot,
  SystemDrive: systemRoot.slice(0, 2),
  windir: systemRoot,
  ComSpec: `${systemRoot}\\System32\\cmd.exe`,
  PATHEXT: '.COM;.EXE;.BAT;.CMD',
  TEMP: temp,
  TMP: temp,
  USERPROFILE: home,
  HOMEDRIVE: home.slice(0, 2),
  HOMEPATH: home.slice(2),
  APPDATA: temp,
  LOCALAPPDATA: temp,
  USERNAME: 'twarrant',
  USERDOMAIN: '',
  LOGONSERVER: '',
  // Git Bash would rewrite a secret that looks like a path of Linux, for each program of Windows that it starts.
  MSYS2_ENV_CONV_EXCL: secrets.join(';'),
});
