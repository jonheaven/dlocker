/**
 * ÐLocker reference code: build, read and check Dogecoin time locks (spec.md). No dependencies.
 * All byte values are Buffers. Amounts are koinu, as BigInt.
 */
import { createHash } from 'node:crypto';

/** Below this a locktime is a block height, from here on it is Unix time (Dogecoin consensus). */
export const LOCKTIME_THRESHOLD = 500_000_000;
export const LOCKTIME_MIN = 17;
/** 0xffffffff itself could never be reached: a block's time is 32 bits and must be past the locktime. */
export const LOCKTIME_MAX = 0xfffffffe;
const P2PKH_VERSION = 0x1e;
const P2SH_VERSION = 0x16;
const MAGIC = Buffer.from('CLTV', 'ascii');

const sha256 = (b) => createHash('sha256').update(b).digest();
const hash160 = (b) => createHash('ripemd160').update(sha256(b)).digest();
const sha256d = (b) => sha256(sha256(b));

// ── addresses ───────────────────────────────────────────────────────────────

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function toBase58Check(version, hash) {
  const body = Buffer.concat([Buffer.from([version]), hash]);
  const full = Buffer.concat([body, sha256d(body).subarray(0, 4)]);
  let n = BigInt(`0x${full.toString('hex')}`);
  let out = '';
  for (; n > 0n; n /= 58n) out = ALPHABET[Number(n % 58n)] + out;
  for (const b of full) {
    if (b !== 0) break;
    out = `1${out}`;
  }
  return out;
}

/** The 20-byte key hash of a normal (D…) address. Throws on anything else: a lock to a P2SH hash can never be opened. */
export function keyHashOf(address) {
  let n = 0n;
  for (const c of address) {
    const v = ALPHABET.indexOf(c);
    if (v < 0) throw new Error('not a Dogecoin address');
    n = n * 58n + BigInt(v);
  }
  const hex = n.toString(16);
  const full = Buffer.from(hex.length > 50 ? '' : hex.padStart(50, '0'), 'hex');
  if (full.length !== 25 || !sha256d(full.subarray(0, 21)).subarray(0, 4).equals(full.subarray(21))) throw new Error('not a Dogecoin address');
  if (full[0] !== P2PKH_VERSION) throw new Error('the owner must be a normal address that starts with D');
  return full.subarray(1, 21);
}

export const ownerAddress = (keyHash) => toBase58Check(P2PKH_VERSION, keyHash);
export const lockAddress = (script) => toBase58Check(P2SH_VERSION, hash160(script));

// ── the lock script (spec 2) ────────────────────────────────────────────────

const validLocktime = (n) => Number.isInteger(n) && n >= LOCKTIME_MIN && n <= LOCKTIME_MAX;

/** Minimal CScriptNum bytes of a positive number. */
function scriptNum(n) {
  const out = [];
  for (let v = n; v > 0; v = Math.floor(v / 256)) out.push(v % 256);
  if (out[out.length - 1] & 0x80) out.push(0);
  return Buffer.from(out);
}

/** `<locktime> CLTV DROP DUP HASH160 <keyHash> EQUALVERIFY CHECKSIG` */
export function lockScript(locktime, keyHash) {
  if (!validLocktime(locktime)) throw new Error('locktime out of range');
  if (keyHash.length !== 20) throw new Error('key hash must be 20 bytes');
  const num = scriptNum(locktime);
  return Buffer.concat([Buffer.from([num.length]), num, Buffer.from('b17576a914', 'hex'), keyHash, Buffer.from('88ac', 'hex')]);
}

/** Reads a lock script. Null unless it is byte for byte what `lockScript` would build. */
export function parseLockScript(script) {
  const len = script[0];
  if (!(len >= 1 && len <= 5) || script.length !== 1 + len + 27) return null;
  let locktime = 0;
  for (let i = len; i >= 1; i--) locktime = locktime * 256 + script[i];
  const keyHash = Buffer.from(script.subarray(1 + len + 5, 1 + len + 25));
  return validLocktime(locktime) && lockScript(locktime, keyHash).equals(script) ? { locktime, keyHash } : null;
}

/** The output script coins are locked in: `HASH160 <hash of the lock script> EQUAL`. */
export const lockOutputScript = (script) => Buffer.concat([Buffer.from('a914', 'hex'), hash160(script), Buffer.from('87', 'hex')]);

// ── the note (spec 3) ───────────────────────────────────────────────────────

/** `OP_RETURN "CLTV" <locktime, 4 bytes, little endian> <keyHash>` */
export function noteScript(locktime, keyHash) {
  if (!validLocktime(locktime)) throw new Error('locktime out of range');
  if (keyHash.length !== 20) throw new Error('key hash must be 20 bytes');
  const time = Buffer.alloc(4);
  time.writeUInt32LE(locktime);
  return Buffer.concat([Buffer.from([0x6a, 28]), MAGIC, time, keyHash]);
}

/** The data pushes of a script, in order, up to the first broken one. Other opcodes are skipped. */
function pushes(script, start = 0) {
  const data = [];
  for (let at = start; at < script.length; ) {
    const op = script[at++];
    if (op > 0x4e) continue;
    const width = op === 0x4c ? 1 : op === 0x4d ? 2 : op === 0x4e ? 4 : 0;
    if (at + width > script.length) return { data, whole: false };
    const len = width ? script.readUIntLE(at, width) : op;
    at += width;
    if (at + len > script.length) return { data, whole: false };
    data.push(script.subarray(at, at + len));
    at += len;
  }
  return { data, whole: true };
}

/** Reads a note, or a whole lock script put in an OP_RETURN. Null for anything else. */
export function parseNote(outputScript) {
  if (outputScript[0] !== 0x6a) return null;
  const data = Buffer.concat(pushes(outputScript, 1).data);
  if (data.length === 28 && data.subarray(0, 4).equals(MAGIC)) {
    const locktime = data.readUInt32LE(4);
    return validLocktime(locktime) ? { locktime, keyHash: Buffer.from(data.subarray(8)) } : null;
  }
  return parseLockScript(data);
}

// ── transactions ────────────────────────────────────────────────────────────

export function parseTx(raw) {
  let at = 0;
  const take = (n) => {
    if (at + n > raw.length) throw new Error('not a whole transaction');
    const part = raw.subarray(at, at + n);
    at += n;
    return part;
  };
  const varint = () => {
    const first = take(1)[0];
    if (first < 0xfd) return first;
    if (first === 0xfd) return take(2).readUInt16LE();
    if (first === 0xfe) return take(4).readUInt32LE();
    return Number(take(8).readBigUInt64LE());
  };
  take(4);
  const inputs = Array.from({ length: varint() }, () => ({
    txid: Buffer.from(take(32)).reverse().toString('hex'),
    vout: take(4).readUInt32LE(),
    scriptSig: take(varint()),
    sequence: take(4).readUInt32LE(),
  }));
  const outputs = Array.from({ length: varint() }, () => ({ value: take(8).readBigUInt64LE(), script: take(varint()) }));
  const locktime = take(4).readUInt32LE();
  if (at !== raw.length) throw new Error('bytes left over after the transaction');
  return { txid: sha256d(raw).reverse().toString('hex'), inputs, outputs, locktime };
}

const describe = (tx, vout, { locktime, keyHash }) => {
  const script = lockScript(locktime, keyHash);
  return { txid: tx.txid, vout, value: tx.outputs[vout].value, locktime, keyHash, owner: ownerAddress(keyHash), address: lockAddress(script), script };
};

/** Every lock a transaction makes and says so in its own note (spec 4.1). */
export function locksIn(tx) {
  const notes = tx.outputs.map((o) => parseNote(o.script)).filter(Boolean);
  return tx.outputs.flatMap((o, vout) => {
    const note = notes.find((n) => lockOutputScript(lockScript(n.locktime, n.keyHash)).equals(o.script));
    return note ? [describe(tx, vout, note)] : [];
  });
}

/** Is output `vout` locked by this script (spec 4.3)? For locks with no note. */
export function lockFromScript(tx, vout, script) {
  const parsed = parseLockScript(script);
  const out = tx.outputs[vout];
  return parsed && out && lockOutputScript(script).equals(out.script) ? describe(tx, vout, parsed) : null;
}

/** The lock script an input reveals when it opens a lock (spec 4.2). `spent` is the output script it spends. */
export function scriptRevealedBy(input, spent) {
  const { data, whole } = pushes(input.scriptSig);
  const last = data[data.length - 1];
  return whole && last && parseLockScript(last) && lockOutputScript(last).equals(spent) ? Buffer.from(last) : null;
}
