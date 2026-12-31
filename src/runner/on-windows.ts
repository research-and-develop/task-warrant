/**
 * On Windows a program that was started outlives the one that started it, and
 * nothing finds it afterwards (tried on 2026-12-31, also with taskkill /T). A job
 * object ends all of them at once, and only a program that calls Windows can make
 * one: so a helper in the PowerShell that comes with Windows does.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

import type { Host, Start } from './host.ts';
import type { Running } from './running.ts';

/**
 * The script goes by its name alone, in the folder it is run in: PowerShell leaves a path without spaces as it
 * is, and Git Bash then takes a "'" or "{" in it for its own.
 *
 * It uses the language alone, and no command of a module. PowerShell would search all modules of the computer for the
 * first one, in each run again, because its list of them lies in the profile. On the computers of GitHub that took
 * minutes (2026-12-31).
 *
 * The helper is in the job itself, and holds the only handle. When it ends, for
 * whatever reason, Windows ends all the others. It also ends when the service
 * does. 9, 144, 16 and 0x2000: JobObjectExtendedLimitInformation, its size, where its
 * flags are, and JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE.
 */
const HELPER = `
$ErrorActionPreference = 'Stop'
$PSModuleAutoloadingPreference = 'None'
try {
$options = [System.CodeDom.Compiler.CompilerParameters]::new()
$options.GenerateInMemory = $true
$null = $options.ReferencedAssemblies.Add('System.dll')
$made = [Microsoft.CSharp.CSharpCodeProvider]::new().CompileAssemblyFromSource($options, @'
using System; using System.Diagnostics; using System.Runtime.InteropServices; using System.Threading;
public static class Job {
  [DllImport("kernel32.dll")] static extern IntPtr CreateJobObjectW(IntPtr attributes, IntPtr name);
  [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job, int kind, IntPtr info, int size);
  [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr process, uint code);
  public static bool Enter(int parent) {
    Process service = Process.GetProcessById(parent);
    IntPtr watched = service.Handle;
    IntPtr job = CreateJobObjectW(IntPtr.Zero, IntPtr.Zero);
    IntPtr info = Marshal.AllocHGlobal(144);
    for (int at = 0; at < 144; at++) Marshal.WriteByte(info, at, 0);
    Marshal.WriteInt32(info, 16, 0x2000);
    if (!SetInformationJobObject(job, 9, info, 144) || !AssignProcessToJobObject(job, GetCurrentProcess())) return false;
    Thread watch = new Thread(() => { service.WaitForExit(); TerminateProcess(GetCurrentProcess(), 1); });
    watch.IsBackground = true;
    watch.Start();
    return true;
  }
}
'@)
if ($made.Errors.HasErrors -or -not $made.CompiledAssembly.GetType('Job')::Enter([int]$env:TWARRANT_PARENT)) { exit 1 }
$ready = $env:TWARRANT_READY; $program = $env:TWARRANT_PROGRAM; $file = $env:TWARRANT_FILE
$null = $ExecutionContext.SessionState.Path.SetLocation([WildcardPattern]::Escape($env:TWARRANT_FOLDER))
$env:USERPROFILE = $env:TWARRANT_PROFILE
if ($env:TWARRANT_MARKED) { [IO.File]::SetAttributes($env:TWARRANT_MARKED, [IO.FileAttributes]::System) }
foreach ($name in 'TWARRANT_FOLDER', 'TWARRANT_PROFILE', 'TWARRANT_PARENT', 'TWARRANT_READY', 'TWARRANT_PROGRAM', 'TWARRANT_FILE', 'TWARRANT_MARKED', 'PSModulePath', 'PSExecutionPolicyPreference') { [Environment]::SetEnvironmentVariable($name, $null) }
[IO.File]::WriteAllText($ready, '')
} catch { exit 1 }
try { & $program $file } catch { [IO.File]::Delete($ready); exit 1 }
exit $LASTEXITCODE
`;

export function startOnWindows({ program, file, folder, env, control, marked }: Start, host: Host): Promise<Running | null> {
  const ready = path.join(control, 'ready');
  const powershell = path.join(env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const child = spawn(powershell, ['-NoProfile', '-NonInteractive', '-Command', HELPER], {
    cwd: folder,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    // PowerShell makes folders in the profile, and the home of the script is to be empty.
    env: { ...env, USERPROFILE: control, TWARRANT_FOLDER: folder, TWARRANT_PROFILE: env['USERPROFILE'] ?? folder, TWARRANT_PARENT: String(host.pid), TWARRANT_READY: ready, TWARRANT_PROGRAM: program, TWARRANT_FILE: path.basename(file), TWARRANT_MARKED: marked ?? '' },
  });
  return Promise.resolve({
    child,
    stop() {
      child.kill('SIGKILL');
    },
    isAllGone: () => Promise.resolve(true),
    // A computer may forbid the helper. Then it ended without having started anything.
    hasBegun: () => existsSync(ready),
  });
}
