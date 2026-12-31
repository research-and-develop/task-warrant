export { withLogin, withoutSecret, withoutServer, withSecret, withServer } from './changes.ts';
export { loginSchema, secretSchema, type VaultContent, type VaultServer } from './content.ts';
export { MAX_VAULT_BYTES, openVault, type SealedVault, sealVault, type VaultMark } from './sealed.ts';
export { factsOf, loginOf, placesIn, Vault } from './vault.ts';
