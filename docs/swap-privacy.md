# Swap traffic and the mixnet

**Update 2026-12-23:** with zingolib c75d5c0c3 the Maya and THORChain reads
(Midgard, mayanode) and the token logos go over Nym. SwapKit stays on clearnet
until zingolib can send its `x-api-key` header and return `Retry-After` over
Nym (zingolib#3481). The rest of this note describes the state before that.

The swap layer's HTTP leaves the machine over clearnet. `swapHttp:request`,
`swapLogo:get`, and the Midgard queries all run Electron's `net.fetch` from the
main process, while the wallet's own indexer traffic rides the Nym mixnet.
`net.fetch` takes the system proxy and certificates, as the browser does; that
is the network's own setting, not the mixnet.

**Decided 2026-08-27: this ships as it is.** Routing swap traffic through the
mixnet is deferred, not rejected, and the options are kept in **If it is
revisited** below so whoever picks it up does not repeat the analysis. What
shipped alongside the decision is the disclosure: the Swap screen now says the
provider sees the user's IP, so the mixnet indicator and this screen stop
disagreeing.

One related finding was accepted in the same pass: `native/Cargo.toml` pins
zingolib by branch against ADR 0024 rule 7, which stands until that branch
merges.

## The shape of it

A quote is an ordinary HTTPS request to the provider, so the provider sees
where it came from along with what it asks. The request has to carry wallet
addresses to be answerable at all, which is what makes this more than a
network-level observation: it puts an address the wallet controls beside
something that identifies the machine. Tracking repeats that for as long as the
swap runs, and the Midgard queries behave the same way.

Keeping those two apart is what a shielded wallet is for, and here they are
not. That is the whole of the concern, and it is why the decision above is a
deferral rather than a dismissal.

The addresses also travel further than the provider. NEAR Intents screens the
addresses in its quote flows against outside AML sources — its own portal,
Binance AML, AMLBot and PureFi, with TRM Labs added for non-dry quotes, per its
Risk & Compliance docs — so a quote the user never commits can still put the
wallet's ZIP-320 address and the counterparty address in front of those
services. The mixnet would not change that; only not sending the addresses
would.

Flashnet used to be asked directly in one case, and no longer is. SwapKit's
`/track` returned the source leg of an inbound Flashnet swap with an empty
hash, so the wallet read that hash from Flashnet's own explorer API, by order
id, over clearnet — telling Flashnet the IP asking about an order it already
held. SwapKit fixed `/track` on 2026-09-21, confirmed against the order the
report was filed with, and the detour and its host came out with this note.

Token logos are a separate leak with a different shape. Their hosts arrive
inside SwapKit's catalog rather than being ours to know, and the asset picker
renders every logo in the list, so opening it contacts whatever CDNs the catalog
names and tells each one that the user is swapping. That part remains.

Two things about them were fixed rather than accepted. `swapLogo:get` used to
fetch any HTTPS URL the renderer named, which answered whether an arbitrary
host serves an image; it now accepts only hosts harvested from the catalog as
it passes through `swapHttp:request`, so the allowlist comes from SwapKit
rather than from a guess here. And the cache, which held data URIs of up to
256 KB with no bound, now evicts oldest-first under a byte budget and
remembers a logo that would not load so the picker stops asking for it.

## What the user is told

`MixnetModal` says the mixnet "hides your IP from the indexer when you send".
Scoped to the indexer, so the text is accurate as written. It is also not what
a user reads off a green mixnet indicator, and a swap sends more to SwapKit
than a send sends to an indexer.

The Swap screen closes that gap directly rather than leaving the reader to
infer it, in the words the decision above settled on: swaps reach SwapKit and
the provider directly, and quoting or tracking one shows them an IP address
alongside the assets, the amount, and the addresses. Stated as what they see,
since that is the fact, and the remedy is the user's to choose.

## The precedent

zingolib ADR 0024 ruled on this shape already. Its Context names the failure:

> Both shipping consumers fetch price over clearnet while their disclaimers
> claim the mixnet covers price-fetch.

and rule 6 resolves it:

> The 2026-07-23 mixnet-only rule is reinstated in full... The driver refuses
> price in every state except ready; a build without the nym feature compiles
> no fetch.

zingo-pc already honours that for price: the display goes dark until the
mixnet converges. Swap traffic is the same shape, carrying more.

Rule 8 leaves narration to each consumer while zingolib owns "the shared
semantic sentences: the IP-correlation disclaimer and refusal remedies", so
whatever is decided here should reach the user in zingolib's words rather than
a second set invented in this repo.

## If it is revisited

Deferred on 2026-08-27, with the analysis kept so the next attempt starts here
rather than at the beginning.

**Through zingolib.** A mixnet-capable HTTP call in zingolib that zingo-pc
consumes, the way price already works. What ADR 0024 asks for by rule 1's "one
mint, N renderers", since zingolib owns the mixnet surface. zingolib's
`NetworkAccess::get` already fetches over Nym, so the work is exposing it.
Costs a new public surface there and a cross-repo change.

Since the Nym client moved inside the wallet (zingolib c50a0bdf1) there is no
local SOCKS5 proxy, so a proxy agent in main is no longer an option.

The other option, saying it out loud and leaving the traffic where it is, is
what shipped. It costs nothing to keep if either of the above lands later: a
screen that has stopped claiming privacy it does not have is still telling the
truth once it does.

## Adjacent

`native/Cargo.toml` pins zingolib by branch. ADR 0024 rule 7: "Consumers
declare exactly one wallet dependency: zingolib at a git rev, never a branch."
A one-line change once `opreturn_on_proposal` lands.
