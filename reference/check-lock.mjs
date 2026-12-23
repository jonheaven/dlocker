#!/usr/bin/env node
/**
 * Check a lock yourself, offline.
 *
 *   node reference/check-lock.mjs <raw transaction hex, or a file holding it> [output number] [lock script hex]
 *
 * Get the raw transaction from any node (`dogecoin-cli getrawtransaction <txid>`) or explorer. The lock
 * script is only needed for a lock made without a note.
 */
import { existsSync, readFileSync } from 'node:fs';
import { LOCKTIME_THRESHOLD, lockFromScript, locksIn, parseTx } from './lock.mjs';

const [source, wanted, scriptHex] = process.argv.slice(2);
if (!source) {
  console.error('Usage: node reference/check-lock.mjs <raw tx hex or file> [output number] [lock script hex]');
  process.exit(2);
}
let tx;
try {
  const hex = (existsSync(source) ? readFileSync(source, 'utf8') : source).trim();
  if (!/^([0-9a-f]{2})+$/i.test(hex)) throw new Error('not hex');
  tx = parseTx(Buffer.from(hex, 'hex'));
} catch (e) {
  console.error(`Could not read that transaction: ${e.message}`);
  process.exit(2);
}
let locks = scriptHex ? [lockFromScript(tx, Number(wanted), Buffer.from(scriptHex, 'hex'))].filter(Boolean) : locksIn(tx);
if (wanted !== undefined) locks = locks.filter((l) => l.vout === Number(wanted));

console.log(`Transaction ${tx.txid}`);
if (!locks.length) {
  console.log('No lock found here.');
  process.exit(1);
}
for (const l of locks) {
  const height = l.locktime < LOCKTIME_THRESHOLD;
  const over = !height && l.locktime * 1000 < Date.now();
  const coins = `${l.value / 100_000_000n}.${String(l.value % 100_000_000n).padStart(8, '0')}`;
  console.log(`
Output ${l.vout} is locked.
  Holds         ${coins} DOGE, and any inscription or token sitting on that coin
  Can open it   ${l.owner}
  Not before    ${height ? `block ${l.locktime}` : `${new Date(l.locktime * 1000).toISOString()}${over ? ' (already passed)' : ''}`}
  Lock address  ${l.address}
  Lock script   ${l.script.toString('hex')}`);
}
console.log('\nOne thing this transaction cannot tell you is whether the lock still stands. Any node can:');
for (const l of locks) console.log(`  dogecoin-cli gettxout ${tx.txid} ${l.vout}`);
console.log('"confirmations" of 1 or more: it is in a block and still locked. An empty answer: it was opened, or never confirmed.');
