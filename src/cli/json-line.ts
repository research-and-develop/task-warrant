/** One value as a line of JSON in plain ASCII, so that the way to the terminal finds nothing to escape a second time. */
export const jsonLine = (value: unknown): string => JSON.stringify(value).replaceAll(/[^ -~]/g, (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`);
