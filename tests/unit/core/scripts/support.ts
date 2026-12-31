/** A script that is right, and can say more. */
export const scriptText = ({ name = 'disk-report', language = 'bash', changes = 'nothing', more = [] as readonly string[], body = 'df -h' } = {}): string => {
  const mark = language === 'node' ? '//' : '#';
  return [`#!/usr/bin/env ${language}`, `${mark} twarrant: ${name}`, `${mark} about: Which disks are nearly full`, `${mark} changes: ${changes}`, ...more, '', body, ''].join('\n');
};
