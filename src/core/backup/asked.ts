/** What the operator can ask about the backup after a sign-in for servers, and what comes back. Only `key` ever holds the recovery key. */

/** One copy that lies ready in the folder of the service, encrypted. The command carries it on, because a folder elsewhere can hang. */
export interface Copy {
  /** Where the operator wants it. */
  readonly folder: string;
  readonly name: string;
  /** Under which name it lies ready: the checksum of the vault that it was made of. */
  readonly ready: string;
}

export type AskedBackup =
  | { readonly do: 'state' }
  /** Shows a new key, which counts once it comes back with `on`. */
  | { readonly do: 'new_key' }
  /** `key` null: the one of before stays. */
  | { readonly do: 'on'; readonly folder: string; readonly key: string | null }
  | { readonly do: 'off' }
  /** `file`: the checksum under which the command has put the file into the folder of the service. */
  | { readonly do: 'look'; readonly file: string; readonly key: string }
  /** The one of the last look. `folder`: where the backup goes on, when there is none here. */
  | { readonly do: 'restore'; readonly folder: string };

/** What another content would change for a server that is in both. Names only. */
export interface ServerChange {
  readonly name: string;
  /** Its address, user or identity. */
  readonly login: boolean;
  readonly key: boolean;
  /** Secrets with another value or another end, those that come back, and those that are lost. */
  readonly other: readonly string[];
  readonly brings: readonly string[];
  readonly loses: readonly string[];
}

export interface Differences {
  readonly brings: readonly string[];
  readonly loses: readonly string[];
  readonly changes: readonly ServerChange[];
  /** So many more that are not named. */
  readonly more_changes: number;
  /** Of those, the ones that would lose a secret. */
  readonly more_losing: number;
  readonly same: number;
}

export interface Looked extends Differences {
  readonly status: 'copy';
  readonly number: number;
  readonly made: string;
  readonly computer: string;
  /** The vault here can't be read, so nobody knows what is lost with it. */
  readonly is_damaged: boolean;
  readonly has_backup: boolean;
}

export type BackupAnswer =
  | { readonly status: 'state'; readonly copy: Copy | null }
  | { readonly status: 'key'; readonly key: string }
  | { readonly status: 'done'; readonly copy: Copy | null }
  | Looked
  | { readonly status: 'bad_folder' | 'bad_key' | 'no_backup' | 'newer' | 'other_key' | 'damaged' | 'nothing' | 'too_many' | 'vault_damaged' | 'vault_newer' };
