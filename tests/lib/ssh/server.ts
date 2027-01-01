/**
 * An SSH server for tests: the real protocol, so that the real `ssh` talks to it, and nothing behind it. A command
 * goes to a function of the test and never to a shell. It listens only on this computer.
 */
import { createHash, createPublicKey, generateKeyPairSync, randomBytes, sign, verify } from 'node:crypto';
import net from 'node:net';

import { answer, EXCHANGES } from './exchange.ts';
import { firstOf, packet, Seal } from './packets.ts';
import { flag, number, Reader, text, uint32 } from './values.ts';

export interface Said {
  readonly code: number;
  readonly out?: string;
  readonly err?: string;
}

export interface SshServerOptions {
  readonly user?: string;
  /** What to do for a command. `gone` settles when the client has left, and `say` prints something before the end. */
  run?(command: string, input: Promise<string>, gone: Promise<void>, say: (out: string) => void): Promise<Said> | Said;
}

export interface SshServer {
  readonly port: number;
  /** As `<kind> <base64>`. */
  readonly identity: string;
  /** Lines as they stand in `authorized_keys`. */
  readonly keys: Set<string>;
  readonly commands: readonly string[];
  /** How many connections came as far as a login that was right. */
  readonly logins: number;
  /** What it says that it takes for a login. It takes only keys all the same. */
  offers: string;
  /** What it can do from now on. */
  upgrade(kind: keyof typeof EXCHANGES): void;
  /** As after a reinstallation: another identity, and none of the keys. */
  reinstall(): void;
  close(): Promise<void>;
}

const VERSION = 'SSH-2.0-TaskWarrantTest';
const SERVICES = { kexInit: 20, newKeys: 21, exchange: 30, reply: 31 } as const;

export async function startSshServer(kind: keyof typeof EXCHANGES = 'hybrid', { user = 'deploy', run = () => ({ code: 0 }) }: SshServerOptions = {}): Promise<SshServer> {
  const state = { kind, host: newHost(), keys: new Set<string>(), commands: [] as string[], logins: 0, offers: 'publickey', user, run };
  const open = new Set<net.Socket>();
  const server = net.createServer((socket) => {
    open.add(socket);
    socket.on('error', () => {});
    socket.once('close', () => open.delete(socket));
    new Connection(socket, state).begin();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('no port');
  return {
    port: address.port,
    get identity() { return `ssh-ed25519 ${state.host.blob.toString('base64')}`; },
    keys: state.keys,
    commands: state.commands,
    get logins() { return state.logins; },
    get offers() { return state.offers; },
    set offers(ways) { state.offers = ways; },
    upgrade(next) { state.kind = next; },
    reinstall() {
      state.host = newHost();
      state.keys.clear();
    },
    close: () => new Promise((resolve) => {
      server.close(() => { resolve(); });
      for (const socket of open) socket.destroy();
    }),
  };
}

function newHost() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return { privateKey, blob: Buffer.concat([text('ssh-ed25519'), text(publicKey.export({ format: 'der', type: 'spki' }).subarray(-32))]) };
}

interface State {
  readonly kind: keyof typeof EXCHANGES;
  readonly host: ReturnType<typeof newHost>;
  readonly keys: ReadonlySet<string>;
  readonly commands: string[];
  logins: number;
  offers: string;
  readonly user: string;
  readonly run: NonNullable<SshServerOptions['run']>;
}

class Connection {
  readonly #socket: net.Socket;
  readonly #state: State;
  #waiting = Buffer.alloc(0);
  #theirVersion: string | null = null;
  #ourInit = Buffer.alloc(0);
  #theirInit = Buffer.alloc(0);
  #session = Buffer.alloc(0);
  #next: { readonly read: Seal; readonly write: Seal } | null = null;
  #read: Seal | null = null;
  #write: Seal | null = null;
  #isIn = false;
  #input = Buffer.alloc(0);
  #inputEnds: () => void = () => {};

  constructor(socket: net.Socket, state: State) {
    this.#socket = socket;
    this.#state = state;
  }

  begin(): void {
    this.#socket.write(`${VERSION}\r\n`);
    const names = (all: readonly string[]): Buffer => text(all.join(','));
    const both = (all: readonly string[]): readonly Buffer[] => [names(all), names(all)];
    this.#ourInit = Buffer.concat([Buffer.from([SERVICES.kexInit]), randomBytes(16), names(EXCHANGES[this.#state.kind]), names(['ssh-ed25519']), ...both(['aes256-gcm@openssh.com']), ...both(['hmac-sha2-256']), ...both(['none']), ...both([]), flag(false), uint32(0)]);
    this.#send(this.#ourInit);
    this.#socket.on('data', (chunk: Buffer) => {
      this.#waiting = Buffer.concat([this.#waiting, chunk]);
      try {
        this.#take();
      } catch {
        this.#socket.destroy();
      }
    });
  }

  #take(): void {
    if (this.#theirVersion === null) {
      const end = this.#waiting.indexOf('\n');
      if (end === -1) return;
      this.#theirVersion = this.#waiting.subarray(0, end).toString().trimEnd();
      this.#waiting = this.#waiting.subarray(end + 1);
    }
    for (let first = firstOf(this.#waiting, this.#read); first !== null; first = firstOf(this.#waiting, this.#read)) {
      this.#waiting = Buffer.from(first.rest);
      this.#message(first.message);
    }
  }

  #send(...parts: readonly Uint8Array[]): void {
    this.#socket.write(packet(Buffer.concat(parts), this.#write));
  }

  #message(message: Buffer): void {
    const read = new Reader(message, 1);
    const kind = message.readUInt8(0);
    if (kind === SERVICES.kexInit) this.#theirInit = Buffer.from(message);
    else if (kind === SERVICES.exchange) this.#exchange(read.bytes());
    else if (kind === SERVICES.newKeys) this.#read = this.#next?.read ?? null;
    // Before this nothing else is said in the open.
    else if (this.#read === null) this.#socket.destroy();
    else if (kind === 5) this.#send(Buffer.from([6]), text(read.text()));
    else if (kind === 50) this.#login(read);
    else if (this.#isIn) this.#channel(kind, read);
  }

  #exchange(theirs: Buffer): void {
    const { host, kind } = this.#state;
    const { ours, secret } = answer(kind, theirs);
    const hash = createHash('sha256').update(Buffer.concat([text(this.#theirVersion ?? ''), text(VERSION), text(this.#theirInit), text(this.#ourInit), text(host.blob), text(theirs), text(ours), secret])).digest();
    this.#session = hash;
    const derive = (letter: string): Buffer => createHash('sha256').update(Buffer.concat([secret, hash, Buffer.from(letter), hash])).digest();
    this.#send(Buffer.from([SERVICES.reply]), text(host.blob), text(ours), text(Buffer.concat([text('ssh-ed25519'), text(sign(null, hash, host.privateKey))])));
    this.#send(Buffer.from([SERVICES.newKeys]));
    this.#next = { read: new Seal(derive('C'), derive('A')), write: new Seal(derive('D'), derive('B')) };
    this.#write = this.#next.write;
  }

  #login(read: Reader): void {
    const [user, service, method] = [read.text(), read.text(), read.text()];
    const refuse = (): void => {
      this.#send(Buffer.from([51]), text(this.#state.offers), flag(false));
    };
    if (method !== 'publickey') return refuse();
    const [isSigned, algorithm, blob] = [read.flag(), read.text(), read.bytes()];
    const isKnown = [...this.#state.keys].some((line) => line.split(' ')[1] === blob.toString('base64'));
    if (user !== this.#state.user || !isKnown || algorithm !== 'ecdsa-sha2-nistp384') return refuse();
    if (!isSigned) return this.#send(Buffer.from([60]), text(algorithm), text(blob));
    const signed = Buffer.concat([text(this.#session), Buffer.from([50]), text(user), text(service), text(method), flag(true), text(algorithm), text(blob)]);
    if (!isRight(blob, signed, read.bytes())) return refuse();
    this.#isIn = true;
    this.#state.logins += 1;
    this.#send(Buffer.from([52]));
  }

  #channel(kind: number, read: Reader): void {
    if (kind === 80) {
      read.bytes();
      if (read.flag()) this.#send(Buffer.from([82]));
    } else if (kind === 90) {
      read.bytes();
      this.#send(Buffer.from([91]), uint32(read.uint32()), uint32(0), uint32(0x7fff_ffff), uint32(32_768));
    } else if (kind === 94) {
      read.uint32();
      this.#input = Buffer.concat([this.#input, read.bytes()]);
    } else if (kind === 96) {
      this.#inputEnds();
    } else if (kind === 98) {
      read.uint32();
      const [what, wantsReply] = [read.text(), read.flag()];
      if (wantsReply) this.#send(Buffer.from([what === 'exec' ? 99 : 100]), uint32(0));
      if (what === 'exec') void this.#execute(read.text());
    }
  }

  /** The other side counts its channel from 0 too, and takes 2 MiB without being asked again. */
  async #execute(command: string): Promise<void> {
    this.#state.commands.push(command);
    const input = new Promise<string>((resolve) => {
      this.#inputEnds = () => { resolve(this.#input.toString('utf8')); };
    });
    const gone = new Promise<void>((resolve) => { this.#socket.once('close', () => { resolve(); }); });
    const say = (out: string): void => {
      for (let at = 0; at < out.length; at += 8_000) this.#send(Buffer.from([94]), uint32(0), text(out.slice(at, at + 8_000)));
    };
    const { code, out = '', err = '' } = await this.#state.run(command, input, gone, say);
    if (this.#socket.destroyed) return;
    say(out);
    if (err !== '') this.#send(Buffer.from([95]), uint32(0), uint32(1), text(err));
    this.#send(Buffer.from([98]), uint32(0), text('exit-status'), flag(false), uint32(code));
    this.#send(Buffer.from([96]), uint32(0));
    this.#send(Buffer.from([97]), uint32(0));
  }
}

function isRight(blob: Buffer, signed: Buffer, signature: Buffer): boolean {
  const point = (read => [read.text(), read.text(), read.bytes()] as const)(new Reader(blob))[2];
  const key = createPublicKey({ key: { kty: 'EC', crv: 'P-384', x: point.subarray(1, 49).toString('base64url'), y: point.subarray(49).toString('base64url') }, format: 'jwk' });
  const outer = new Reader(signature);
  if (outer.text() !== 'ecdsa-sha2-nistp384') return false;
  const both = new Reader(outer.bytes());
  const half = (): Buffer => {
    const bytes = both.bytes();
    if (!number(bytes).subarray(4).equals(bytes)) throw new Error('not the shortest form');
    const short = bytes[0] === 0 ? bytes.subarray(1) : bytes;
    return Buffer.concat([Buffer.alloc(48 - short.length), short]);
  };
  return verify('sha384', signed, { key, dsaEncoding: 'ieee-p1363' }, Buffer.concat([half(), half()]));
}
