# Instructions for AI agents

You are working on, or building a wallet, indexer or site for, ÐLocker: time locks on Dogecoin. A mistake here can
make someone's coins impossible to move, for ever.

## Ground truth

- `spec.md` is the prose. `reference/lock.mjs` is the executable form (no dependencies). `vectors/conformance.json`
  decides disputes. `npm test` must pass after every change.
- Live locks already use this format. The script (§2) and the note (§3) MUST NOT change.

## Rules you must not get wrong

1. **The owner hash comes from a P2PKH address** (`D…`, version byte `0x1e`). Never decode an address and use its hash
   without checking the version. A lock to a script address can never be opened.
2. **Locktime is in seconds**, not milliseconds. 500,000,000 and up is a date, below is a block height.
3. **Compare every byte.** Rebuild the script from its two values and compare. Do not accept "close enough" scripts.
4. **A note proves nothing until its script hashes to an output** of the same transaction.
5. **Opening needs three things:** `nLockTime` ≥ the locktime and of the same kind, `nSequence` below `0xffffffff` on
   the lock input, and the lock script as the last push.
6. **What a lock holds comes from an asset index**, never from the maker, the link or the note.
7. **Fees:** `ceil(bytes × 0.01 Ð/kB)` plus 0.01 Ð per spendable output under 0.01 Ð. Nothing under 0.001 Ð.

8. **A DRC-20 transfer ticket is not art.** Locking one moves the tokens in with no way out. Refuse it, and follow §5.1:
   ticket in, lock, ticket out, each spending the one before.

## Things that look like improvements and are not

- A second key "in case the owner needs help". Then it is not a lock.
- Letting a site decide what counts as a lock. The chain decides.
- A new `p:` name or marker. The note is `CLTV` and stays so.

## When you are unsure

Write a failing vector that shows the case, and stop. Do not pick a behaviour silently.
