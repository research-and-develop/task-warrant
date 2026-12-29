/** Asks the browser for a passkey. The address of this page is written into every answer by the browser itself. */

export interface NewPasskey {
  readonly challenge: string;
  /** Those that are there already, so that no second one is made in the same place. */
  readonly ids: readonly string[];
  readonly name: string;
  readonly user: string;
  readonly algorithms: readonly number[];
}

const HOST = 'localhost';
const FOR_A_PASSKEY_MS = 120_000;

const bytes = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (character) => character.charCodeAt(0));
const text = (buffer: ArrayBuffer): string => btoa(String.fromCharCode(...new Uint8Array(buffer))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const listed = (ids: readonly string[]): PublicKeyCredentialDescriptor[] => ids.map((id) => ({ type: 'public-key', id: bytes(id) }));

/** Null when nobody used one, whatever the reason: the browser doesn't tell a page. */
export async function used(challenge: string, ids: readonly string[]): Promise<object | null> {
  try {
    const credential = await navigator.credentials.get({ publicKey: { challenge: bytes(challenge), rpId: HOST, allowCredentials: listed(ids), userVerification: 'required', timeout: FOR_A_PASSKEY_MS } });
    if (!(credential instanceof PublicKeyCredential) || !(credential.response instanceof AuthenticatorAssertionResponse)) return null;
    const { clientDataJSON, authenticatorData, signature } = credential.response;
    return { id: credential.id, client: text(clientDataJSON), authenticator: text(authenticatorData), signature: text(signature) };
  } catch {
    return null;
  }
}

export async function made({ challenge, ids, name, user, algorithms }: NewPasskey): Promise<{ readonly id: string } | null> {
  try {
    const credential = await navigator.credentials.create({
      publicKey: {
        challenge: bytes(challenge),
        rp: { id: HOST, name: 'TaskWarrant' },
        user: { id: bytes(user), name, displayName: name },
        pubKeyCredParams: algorithms.map((alg) => ({ type: 'public-key', alg })),
        excludeCredentials: listed(ids),
        authenticatorSelection: { userVerification: 'required', residentKey: 'preferred' },
        attestation: 'none',
        timeout: FOR_A_PASSKEY_MS,
      },
    });
    if (!(credential instanceof PublicKeyCredential) || !(credential.response instanceof AuthenticatorAttestationResponse)) return null;
    const { response } = credential;
    const key = response.getPublicKey();
    return key === null ? null : { id: credential.id, ...{ key: text(key), algorithm: response.getPublicKeyAlgorithm(), client: text(response.clientDataJSON), authenticator: text(response.getAuthenticatorData()) } };
  } catch {
    return null;
  }
}
