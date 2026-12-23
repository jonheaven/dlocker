import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  keyHashOf, lockAddress, lockFromScript, lockOutputScript, lockScript, locksIn, noteScript, ownerAddress, parseLockScript, parseNote, parseTx, scriptRevealedBy,
} from './lock.mjs';

const v = JSON.parse(readFileSync(new URL('../vectors/conformance.json', import.meta.url), 'utf8'));
const buf = (hex) => Buffer.from(hex, 'hex');
const keyHash = buf(v.owner.keyHash);

test('owner address and key hash', () => {
  assert.equal(ownerAddress(keyHash), v.owner.address);
  assert.deepEqual(keyHashOf(v.owner.address), keyHash);
  assert.throws(() => keyHashOf(v.scripts[0].address), /starts with D/);
  assert.throws(() => keyHashOf(`${v.owner.address.slice(0, -1)}1`), /not a Dogecoin address/);
});

for (const s of v.scripts) {
  test(`lock script: ${s.why}`, () => {
    const script = lockScript(s.locktime, keyHash);
    assert.equal(script.toString('hex'), s.script);
    assert.deepEqual(parseLockScript(script), { locktime: s.locktime, keyHash });
    assert.equal(lockOutputScript(script).toString('hex'), s.output);
    assert.equal(lockAddress(script), s.address);
    assert.equal(noteScript(s.locktime, keyHash).toString('hex'), s.note);
  });
}

for (const r of v.rejectedScripts) test(`not a lock script: ${r.why}`, () => assert.equal(parseLockScript(buf(r.script)), null));
for (const n of v.notes.accepted) test(`note: ${n.why}`, () => assert.deepEqual(parseNote(buf(n.script)), { locktime: v.scripts[0].locktime, keyHash }));
for (const n of v.notes.rejected) test(`not a note: ${n.why}`, () => assert.equal(parseNote(buf(n.script)), null));

test('locktimes that can never open are refused', () => {
  for (const n of [0, 16, 0xffffffff, 1.5, -1]) assert.throws(() => lockScript(n, keyHash));
});

test('a lock is found from its transaction alone', () => {
  const tx = parseTx(buf(v.lockTx.raw));
  assert.equal(tx.txid, v.lockTx.txid);
  const locks = locksIn(tx);
  assert.equal(locks.length, 1);
  assert.equal(locks[0].vout, v.lockTx.lock.vout);
  assert.equal(String(locks[0].value), v.lockTx.lock.value);
  assert.equal(locks[0].locktime, v.lockTx.lock.locktime);
  assert.equal(locks[0].owner, v.owner.address);
});

test('a note that matches no output makes no lock', () => {
  const tx = parseTx(buf(v.lockTx.raw));
  tx.outputs[0].script = lockOutputScript(lockScript(v.lockTx.lock.locktime + 1, keyHash));
  assert.deepEqual(locksIn(tx), []);
});

test('without a note, the lock script proves it', () => {
  const tx = parseTx(buf(v.lockTx.raw));
  tx.outputs.splice(1, 1);
  assert.deepEqual(locksIn(tx), []);
  assert.equal(lockFromScript(tx, 0, buf(v.lockTx.lock.script)).owner, v.owner.address);
  assert.equal(lockFromScript(tx, 1, buf(v.lockTx.lock.script)), null);
});

test('opening a lock reveals its script', () => {
  const { raw, spends, reveals } = v.unlockTx;
  const input = parseTx(buf(raw)).inputs[0];
  assert.deepEqual([input.txid, input.vout], [spends.txid, spends.vout]);
  assert.equal(scriptRevealedBy(input, buf(spends.output)).toString('hex'), reveals);
  assert.equal(scriptRevealedBy(input, lockOutputScript(buf('00'))), null);
});

test('a cut-off transaction is refused', () => {
  assert.throws(() => parseTx(buf(v.lockTx.raw.slice(0, -2))));
  assert.throws(() => parseTx(buf(`${v.lockTx.raw}00`)));
});

test('an early try can never open anything: no signature, and a key that is not the owner\'s', async () => {
  const { earlyTries } = await import('./try-early.mjs');
  const [lock] = locksIn(parseTx(buf(v.lockTx.raw)));
  const [honest, lying] = earlyTries(lock, lock.locktime - 86_400).map((t) => parseTx(buf(t.hex)));
  assert.equal(honest.locktime, lock.locktime);
  assert.ok(lying.locktime < lock.locktime);
  for (const tx of [honest, lying]) {
    assert.deepEqual([tx.inputs[0].txid, tx.inputs[0].vout], [lock.txid, lock.vout]);
    assert.equal(tx.inputs[0].scriptSig.subarray(0, 35).toString('hex'), `0021${'00'.repeat(33)}`);
    assert.ok(scriptRevealedBy(tx.inputs[0], lockOutputScript(lock.script)).equals(lock.script));
  }
});
