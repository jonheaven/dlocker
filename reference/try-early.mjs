#!/usr/bin/env node
/**
 * Try to open a lock early, and read Dogecoin's own refusal. No key needed, nothing can move.
 *
 *   node reference/try-early.mjs <raw transaction hex, or a file holding it> [output number]
 *
 * It prints two transactions to hand to your own node. A node checks the date before it looks at the signature,
 * so both leave the signature out and carry a key of zeros. That makes them invalid for ever, date or no date:
 * nobody can use them to open the lock, now or later. What you get to see is WHY the node says no.
 */
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { LOCKTIME_THRESHOLD, locksIn, parseTx } from './lock.mjs';

const RELAY_FEE = 1_000_000n; // 0.01 DOGE, so a node never stops at "fee too low" before it reaches the date
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(n); return b; };

/** An unsigned spend of a lock. `lockTime` is the time the transaction claims it is. */
export function earlySpend({ txid, vout, value, script, keyHash }, lockTime) {
  const scriptSig = Buffer.concat([Buffer.from([0x00, 33]), Buffer.alloc(33), Buffer.from([script.length]), script]);
  // The coins would go back to their owner. A coin too small to pay its own way is written as all fee.
  const back = value - RELAY_FEE;
  const out = back >= 1_000_000n
    ? Buffer.concat([u64(back), Buffer.from('1976a914', 'hex'), keyHash, Buffer.from('88ac', 'hex')])
    : Buffer.concat([u64(0n), Buffer.from('016a', 'hex')]);
  return Buffer.concat([
    u32(1), Buffer.from([1]), Buffer.from(txid, 'hex').reverse(), u32(vout), Buffer.from([scriptSig.length]), scriptSig,
    u32(0xfffffffe), Buffer.from([1]), out, u32(lockTime),
  ]);
}

/** The honest try names the real date. The other lies and names a time that has already passed. */
export function earlyTries(lock, now = Math.floor(Date.now() / 1000)) {
  const past = lock.locktime < LOCKTIME_THRESHOLD ? 1 : Math.min(now - 7_200, lock.locktime - 1);
  return [
    { name: 'With the real date', expect: 'non-final', hex: earlySpend(lock, lock.locktime).toString('hex') },
    { name: 'Pretending the date has passed', expect: 'Locktime requirement not satisfied', hex: earlySpend(lock, past).toString('hex') },
  ];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [source, wanted] = process.argv.slice(2);
  if (!source) {
    console.error('Usage: node reference/try-early.mjs <raw tx hex or file> [output number]');
    process.exit(2);
  }
  const tx = parseTx(Buffer.from((existsSync(source) ? readFileSync(source, 'utf8') : source).trim(), 'hex'));
  const locks = locksIn(tx).filter((l) => wanted === undefined || l.vout === Number(wanted));
  if (!locks.length) {
    console.log('No lock found here.');
    process.exit(1);
  }
  for (const l of locks) {
    if (l.locktime >= LOCKTIME_THRESHOLD && l.locktime * 1000 < Date.now()) {
      console.log(`Output ${l.vout} is past its date already, so there is nothing early to try.`);
      continue;
    }
    for (const t of earlyTries({ ...l, txid: tx.txid })) {
      console.log(`\n${t.name}. The node should answer: ${t.expect}\n  dogecoin-cli sendrawtransaction ${t.hex}`);
    }
  }
}
