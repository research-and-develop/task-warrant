/** Values for scripts that ask for a secret, as long as there is no vault. New ones for each run, so none is worth anything. */
export const madeUpSecrets = (newId: () => string) => (target: string, name: string): string => `made-up-${name}-for-${target}-${newId()}`;
