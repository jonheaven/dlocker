# ÐLocker: time locks on Dogecoin

Version 1.1 (adds DRC-20 tokens, §5.1. The lock itself is unchanged). License: CC0. Reference code: [reference/lock.mjs](reference/lock.mjs). Test vectors:
[vectors/conformance.json](vectors/conformance.json).

You put DOGE, a Doginal or a token behind a date. Until that date nobody can move it, including you. After
it, only your key can. Dogecoin itself enforces this. No company or website is involved, and there is no key
or setting that opens a lock early. What a *token* lock holds is counted by that token's indexers, as always.

Nothing new is needed from Dogecoin. A lock is a standard P2SH output using `OP_CHECKLOCKTIMEVERIFY`
([BIP65](https://github.com/bitcoin/bips/blob/master/bip-0065.mediawiki)), enforced on mainnet since block
3,464,751. This document fixes one script and one short on-chain note, so that every wallet can open, and
every site can find and check, a lock made anywhere.

The key words MUST, MUST NOT, SHOULD, SHOULD NOT and MAY are used as described in RFC 2119.

## 1. Words

| Word | Meaning |
| --- | --- |
| Lock | An unspent or once-unspent output that pays the lock output script (§2). |
| Owner | The holder of the key whose hash is in the lock script. The only one who can open it. |
| Locktime | The number in the script that says when it opens. A date, or a block height. |
| Note | A small `OP_RETURN` in the same transaction that says what the lock script is (§3). |
| Open | To spend the lock after its locktime. |

## 2. The lock

A lock is made of two values:

| Value | Rule |
| --- | --- |
| `locktime` | A whole number from 17 to 4,294,967,294. **500,000,000 or more is a date** in Unix seconds (UTC). Less is a **block height**. |
| `keyHash` | The 20-byte key hash of the owner's normal (P2PKH) address, the kind that starts with `D`. |

The **lock script** is exactly:

```
<locktime> OP_CHECKLOCKTIMEVERIFY OP_DROP OP_DUP OP_HASH160 <keyHash> OP_EQUALVERIFY OP_CHECKSIG
```

- `<locktime>` is pushed as a minimal script number: little endian, with a zero byte added only when the top
  bit of the last byte is set. A date takes 4 bytes until January 2038 and 5 bytes after. A date before 2038
  makes a 32-byte script:

  ```
  04 <4 bytes> b1 75 76 a9 14 <20 bytes> 88 ac
  ```

- Any other script, however similar, is not a ÐLocker lock. Readers MUST rebuild the script from its two
  values and compare every byte.

The coins sit in the P2SH output of that script:

```
OP_HASH160 <HASH160(lock script)> OP_EQUAL
```

Its address starts with `9` or `A`.

Software that makes locks:

- MUST refuse an owner address that is not P2PKH. A lock to the hash inside a script address (`9…` or `A…`)
  **can never be opened by anyone**.
- MUST refuse a locktime that has already passed.
- MUST refuse a locktime above 4,294,967,294 (7 February 2106, 06:28:14 UTC). A transaction has only 4 bytes for the
  time, so coins locked past that **can never be opened by anyone**.
- MUST show the owner the final date before they sign.
- MAY offer any lengths it likes, up to that last date. This spec sets no other limit.
- SHOULD use a date, not a height, when the lock is for people to read.

## 3. The note

A P2SH output shows only a hash, so on its own nobody can tell it is a lock. The transaction that makes the
lock SHOULD say so in one `OP_RETURN` output of value 0:

```
OP_RETURN "CLTV" || locktime (4 bytes, unsigned, little endian) || keyHash (20 bytes)
```

That is a single 28-byte push: `6a 1c 43 4c 54 56 <4 bytes> <20 bytes>`.

The note is public on purpose. It also means the owner can never lose the lock by losing a file: the date
and the key hash are on chain, and any tool can rebuild the script from them.

The note **claims** nothing by itself. It counts only when the script it describes hashes to an output of the
same transaction (§4.1).

**When there is no room for a note.** Dogecoin nodes relay only one `OP_RETURN` per transaction. A transaction
that needs it for something else, such as moving a Dune, leaves the note out. The lock is just as strong. It is
found by one of the other two ways in §4, and the maker MUST show the owner the locktime to keep.

## 4. Finding locks

An indexer finds a lock in any of three ways. All three end with the same test: the script hashes to the
output.

### 4.1 By its note

For each transaction, for each output whose script starts with `OP_RETURN`:

1. Read the data pushes after it, in order, up to the end or the first broken push, skipping other opcodes.
   Join them.
2. If the result is 28 bytes and starts with `CLTV`, read `locktime` and `keyHash` from it. If it is itself a
   lock script (§2), read them from that.
3. Build the lock script and its P2SH output script. **Every output of this transaction with that exact script is
   a lock.** If there is none, ignore the note.

### 4.2 When it is opened

Opening a lock reveals its script as the last push of the input's scriptSig. If that is a lock script, and it
hashes to the output being spent, the output was a lock. If it was not known yet, record it as opened.

### 4.3 When someone shows the script

Anyone MAY hand an indexer a transaction id, an output number and a lock script. The indexer MUST check that the
script is a lock script and hashes to that output. It MUST NOT believe anything else it is told, such as what
the lock holds.

### 4.4 What to record

| Field | Value |
| --- | --- |
| Id | Transaction id and output number |
| Locktime, owner | From the lock script |
| Locked at | The time of the block that holds the lock transaction |
| Length in days | `ceil((locktime − locked at) / 86,400)`, for date locks |
| State | `active` while unspent. `opened` once spent, with the spending transaction |

A lock not yet in a block can still vanish. Show it as pending, and give it no rank or reward. On a chain
reorganisation, undo and redo like any other index state.

**What a lock holds** comes from an index of that asset, asked about that exact output: an ord-compatible index
for a Doginal, a Dunes index for a Dune. It MUST NOT come from the note, the maker or a link. DRC-20 balances
belong to addresses, not outputs: see §5.1.

## 5. Making a lock

**DOGE.** Pay the amount to the lock output, add the note, return the change.

**A Doginal.** Spend its coin as **input 0** and make the lock **output 0**, with exactly the same value. By
ordinal theory the inscription lands in the lock. Pay the network fee from other coins. Do not use a coin that
carries something else as a fee coin.

**A Dune.** Send the balance to the lock output with a normal Dunes edict. Its `OP_RETURN` takes the place of
the note (§3).

**DRC-20 tokens.** They do not sit in a coin, so they need two tickets. See §5.1.

**The fee.** Miners want `ceil(bytes × 0.01 Ð/kB)`, plus 0.01 Ð for each spendable output under 0.01 Ð. No output
may be under 0.001 Ð. Locking a Doginal that sits on 0.001 Ð, with one fee coin and change, is about 410 bytes:
0.0141 Ð. Without the extra 0.01 Ð it can wait forever.

### 5.1 DRC-20 tokens

DRC-20 indexers keep a balance per address. Only a transfer inscription (a *ticket*) moves it, and only the first
time it is sent. **Never lock a ticket the way you lock a Doginal.** Sending it into the lock moves the tokens to the
lock address and uses the ticket up, so opening the lock returns a used ticket and leaves the tokens behind.

A DRC-20 lock therefore has a way in and a way out:

| # | Transaction | What it does |
| --- | --- | --- |
| 1, 2 | Commit and reveal of **ticket in** | A transfer inscription for the amount, on the owner's address |
| 3 | **The lock** | Ticket in is input 0, the lock is output 0, plus the note (§3). The lock address now holds the tokens. This is the lock's transaction id |
| 4, 5 | Commit and reveal of **ticket out** | A transfer inscription for the same amount, sent straight to the same lock address. It has no note of its own |

Rules for software that makes one:

- Both tickets use the same `tick` and `amt`. The owner's *available* balance MUST cover the amount.
- Ticket out counts only if the lock address already has the tokens when it is read. So each transaction MUST spend an
  output of the one before it, which makes this the only order a block can hold them in.
- All five SHOULD be signed, and saved, before the first is sent. Resending the rest finishes a lock that stopped halfway.
- The two tickets and the lock each make an output under 0.01 Ð and pay the extra 0.01 Ð for it (see The fee).

**Opening.** Spend ticket out as in §6, to the owner's own address, at the same value. The owner is credited. Software
SHOULD spend the lock's own output in the same transaction, coin *k* to output *k*, so the lock is marked opened too.

**If ticket out is missing**, or does not cover the balance, inscribe a new one to the lock address for what is
*available* there. Anyone can pay for it and it can be done at any time, before or after the date. The same step rescues
a ticket that was locked as if it were a Doginal.

**Showing one.** A lock whose input 0 is the first move of a DRC-20 ticket is a token lock. Show the balance a DRC-20
index gives for the lock address, never the ticket's text on its own, since a ticket may have been void. Do not count
it, or its tickets, as a Doginal. Several locks with the same owner and locktime share one address, and so one balance.

**What the chain does and does not enforce.** Dogecoin enforces the date: nothing can leave the lock address before it.
The balance itself is what DRC-20 indexers agree on, as with all DRC-20 tokens. Tell people so. No indexer needs a new
rule for any of this.

## 6. Opening a lock

After the locktime, the owner spends the lock with:

- the transaction's `nLockTime` at least the lock's `locktime`, and of the same kind (date or height);
- the lock input's `nSequence` below `0xffffffff` (use `0xfffffffe`);
- the scriptSig `<signature> <public key> <lock script>`, where the signature is a legacy `SIGHASH_ALL` signature
  with the lock script as its script code.

With a compressed key, an input that opens a date lock is at most 182 bytes (183 from 2038). When a Doginal comes out, keep the lock as input 0, send it to
output 0 at the same value, and pay the fee from another coin: a 0.001 Ð coin cannot pay its own way out.

**When exactly does it open?** For a height, once the chain has reached that block. For a date, Dogecoin Core
relays and mines the transaction once the **median time of the last 11 blocks** is past the locktime, usually a
few minutes after. Software SHOULD say "a few minutes after the date" and try again, not report a failure.

**Could it open early?** Not by any choice of the owner. The consensus rule on Dogecoin mainnet compares the
locktime with the block's own time, and nodes accept a block stamped up to two hours ahead. So a miner running
changed software could include it up to about two hours before the date. That is the whole margin. If two hours
matter, use a height.

## 7. Checking a lock yourself

You need the raw transaction and any Dogecoin node or explorer. You do not need to trust whoever sent you the
link.

1. Get the raw transaction by its id.
2. Find the output starting `6a1c434c5456`. The next 4 bytes, read backwards, are the date. The last 20 are the
   owner's key hash.
3. Build the lock script (§2) from those two values and take its HASH160.
4. The lock output must be `a914`, that hash, `87`. If it matches, the coins **cannot** move before the date.
5. Ask a node for the output: `dogecoin-cli gettxout <txid> <output>`. One or more confirmations means it is in a
   block and still locked. An empty answer means it was opened, or never confirmed.
6. For a Doginal, ask any ord-compatible explorer where the inscription sits. It must be this output.

`node reference/check-lock.mjs <raw transaction>` does steps 2 to 4 offline.

## 8. What a lock proves, and what it does not

It proves that these coins cannot move before this date, that only this key can open them after it, and since
which block.

It does not prove:

- **who made it.** Anyone can lock their own coins to someone else's key. It is a gift that arrives later.
- **that the owner still wants it.** A lock is a promise already kept, not an opinion.
- **that the key was not sold or shared.** Someone could sell the whole wallet. The coins still do not move.
- **that a Doginal belongs to a collection, or what it is worth.** Ask the collection's own list.

## 9. Safety

- **There is no undo.** Not for the owner, not for the site, not for a support desk. Say so before signing.
- **Keep the recovery phrase.** The lock opens only with the owner's key. If it is lost, so are the coins.
- **A lock is public.** The note ties the date to the owner's address for anyone to read.
- **A lock pays nothing.** It earns no yield. A site that promises some is doing something else.
- **One script only.** Never sign a "lock" whose script has a second key or another branch. That is a different
  deal, whatever it is called. Readers MUST NOT show it as a ÐLocker lock.

## 10. Height locks

Block-height locks are valid and open the same way. Since a height is not a date, software MUST NOT put one into
day counts, or rank it next to date locks, by reading the height as a time.

## 11. Test vectors

[vectors/conformance.json](vectors/conformance.json) holds the scripts, addresses and notes for ten locktimes, the
notes and scripts that must be refused, and one signed lock transaction with the signed transaction that opens it.
They were built with a separate library, and the opening transaction was run through its script interpreter: it
passes at the date and fails one second early, with a height for a date, with a final sequence number, and with
the wrong key.

The format has also been through a full year on two Dogecoin Core 1.14.9 regtest nodes under mainnet relay rules, with the
clocks moved forward. Opening was refused a day early, with a false date, and in the first second of the date itself. Ten
minutes later the coins came back whole.

One of them, for the owner key hash `fc7250a211deddc70ee5a2738de5f07817351cef`:

| | |
| --- | --- |
| Locktime | 1,829,520,000 (December 23, 2027, 0:00 UTC) |
| Lock script | `0480420c6db17576a914fc7250a211deddc70ee5a2738de5f07817351cef88ac` |
| Lock address | `9wdQQPrHm1mhNBVe1XbU2DK6vGYQwoqzm9` |
| Note | `6a1c434c545680420c6dfc7250a211deddc70ee5a2738de5f07817351cef` |

## 12. Not part of this spec

Leaderboards, medals, tiers and rewards. Every site can make its own from the same public locks.
[doginals.lol/lock](https://doginals.lol/lock) explains how it ranks them.
