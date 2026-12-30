/** Starts the browser of the person at this computer, with the link to our page and nothing else. */
import { spawn } from 'node:child_process';

export interface OpenerHost {
  readonly platform: string;
  readonly env: Readonly<Record<string, string | undefined>>;
}

/** Whoever answers in the place of the service must not get anything else started. */
const OURS = /^http:\/\/localhost:\d{1,5}\/#[A-Za-z0-9_-]{22}$/;

/** False when nothing was started. Then the person opens it. */
export function openInBrowser(address: string, { platform, env }: OpenerHost): Promise<boolean> {
  const command = OURS.test(address) ? openerOf({ platform, env }) : null;
  if (command === null) return Promise.resolve(false);
  const [file, ...args] = command;
  return new Promise((resolve) => {
    try {
      const child = spawn(file, [...args, address], { detached: true, stdio: 'ignore', windowsHide: true });
      child.once('error', () => {
        resolve(false);
      });
      child.once('spawn', () => {
        child.unref();
        resolve(true);
      });
    } catch {
      resolve(false);
    }
  });
}

/** By its full path: a program with the same name could lie in the folder somebody works in. */
export function openerOf({ platform, env }: OpenerHost): readonly [string, ...string[]] | null {
  // Over SSH the browser would open where nobody sits.
  if (env['BROWSER'] === 'none' || env['SSH_CONNECTION'] !== undefined) return null;
  if (platform === 'win32') return ['C:\\Windows\\System32\\rundll32.exe', 'url.dll,FileProtocolHandler'];
  if (platform === 'darwin') return ['/usr/bin/open'];
  // The browser of Windows, which reaches a service in WSL under the same name.
  if (env['WSL_DISTRO_NAME'] !== undefined) return ['/mnt/c/Windows/System32/rundll32.exe', 'url.dll,FileProtocolHandler'];
  // Without a desktop it may start a browser made of text, in the terminal that is asking.
  return env['DISPLAY'] !== undefined || env['WAYLAND_DISPLAY'] !== undefined ? ['/usr/bin/xdg-open'] : null;
}
