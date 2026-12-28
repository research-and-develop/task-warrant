import { integer, object, string } from '../../kit/schema/index.ts';
import { isUtcTime } from '../../kit/time/index.ts';
import type { Operation } from './operation.ts';

const mount = string({
  maxLength: 255,
  pattern: '^/$|^(?:/(?!\\.{1,2}(?:/|$))[A-Za-z0-9._-]+)+$',
  description: 'an absolute mount point such as / or /var/log, without "." or ".." as a part',
});

const result = object({
  mount,
  total_bytes: integer({ min: 0 }),
  available_bytes: integer({ min: 0 }),
  measured_at: string({ maxLength: 24, pattern: 'Z$', description: 'a time in UTC with milliseconds, such as 2026-12-28T09:00:00.000Z' }),
});

/** How full a file system is. Public: contracts/v1/host.disk_usage.md. */
export const diskUsage: Operation = {
  name: 'host.disk_usage',
  arguments: object({ mount }),
  checkResult(args, answer) {
    const parsed = result.parse(answer);
    if (!parsed.ok) return null;
    const { value } = parsed;
    const fits = value.mount === args['mount'] && value.available_bytes <= value.total_bytes && isUtcTime(value.measured_at);
    return fits ? value : null;
  },
};
