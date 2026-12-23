# ÐLocker: time locks on Dogecoin

**Lock DOGE, a Doginal or a token until a date you pick. It stays yours the whole time. Dogecoin just won't let it
move early, not even for you.**

On [doginals.lol](https://doginals.lol/lock) this is simply called **Lock**. ÐLocker is the name of the open format
underneath, so that any wallet, site or explorer can make, open, find and check the same locks.

- **No middleman.** The coins sit at a Dogecoin address only your key can open, and only after the date. If every
  website closed tomorrow, the lock would still hold, and you could still open it.
- **Anyone can check it.** The date and the owner are written on chain, next to the lock.
- **Nothing new to trust.** One standard script, in use on Dogecoin since block 3,464,751. No token, no protocol fee, no admin key.

## Check a lock yourself

Get the raw transaction from any Dogecoin node or explorer, then:

```
git clone https://github.com/jonheaven/dlocker
cd dlocker
node reference/check-lock.mjs <raw transaction hex, or a file with it in>
```

It needs Node 18 or newer, installs nothing, and works offline. It prints who can open the lock, when, and one
command to ask your own node whether it is still locked. To do it by hand, follow
[section 7 of the spec](spec.md#7-checking-a-lock-yourself).

### Try to break it

```
node reference/try-early.mjs <raw transaction hex, or a file with it in>
```

This prints two attempts to open the lock early, ready to hand to your own node. No key is needed: a node checks the date
before the signature. Both carry no signature and a key of zeros, so they can never open anything, not even after the date.

| Attempt | What Dogecoin Core 1.14.9 answers |
| --- | --- |
| With the real date | `non-final` |
| Pretending the date has passed | `Locktime requirement not satisfied` |

## Build it into your app

1. Read [spec.md](spec.md). The whole format is one script and one 28-byte note.
2. Copy [reference/lock.mjs](reference/lock.mjs), or write your own and run it against
   [vectors/conformance.json](vectors/conformance.json).
3. Put the note in your lock transactions. Every indexer that follows this spec will find them, with no sign-up and
   nobody to ask.

```js
import { keyHashOf, lockAddress, lockScript, noteScript } from './reference/lock.mjs';

const keyHash = keyHashOf('D…');                       // the owner's own address
const locktime = Date.parse('2027-12-23') / 1000;      // the date
const script = lockScript(locktime, keyHash);
lockAddress(script);                                   // send the coins here
noteScript(locktime, keyHash);                         // and add this output, value 0
```

**Three mistakes that lose coins for good:** locking to an address that does not start with `D`, a date typed in
milliseconds, and not telling people there is no undo. The reference code refuses the first two.

## Questions

**Who holds the coins while they are locked?** Nobody but the chain. They are at an address made from your key and
the date.

**Can the site, or a hacker of the site, open a lock early?** No. There is no such key. The rule is checked by every
Dogecoin node.

**How long can a lock be?** As long as Dogecoin can count: until February 2106. Your app can offer any lengths it likes.
Past that date nothing could ever open it, so the format refuses it.

**Can I add time to a lock?** Not to one already made. When it opens, lock it again.

**Can I lock DRC-20 tokens?** Yes, with two tickets: one takes the tokens in, one is left inside to bring them out. The
steps are in [section 5.1 of the spec](spec.md#51-drc-20-tokens). Never lock a transfer ticket like a picture: the tokens
would stay behind.

**Can I open part of it?** A lock opens all at once. Make several locks for several dates.

**What if I lose my wallet?** Restore it from its recovery phrase and open the lock as usual. Without the phrase the
coins are gone.

**Why not use a smart contract?** Because this needs none. Fewer parts, fewer ways to fail.

**How is this different from ÐLock?** ÐLock was a draft for *saying* you will hold. ÐLocker makes the coins unable to
move.

## In use

| | |
| --- | --- |
| [doginals.lol/lock](https://doginals.lol/lock) | Make, open, check and share locks. Boards and medals |
| dogex | Finds every lock on chain and serves them at `/api/dlocker` |

Built it in too? Open a pull request and add yourself.

`npm test` runs the vectors. License: CC0. Take it, no credit needed.
