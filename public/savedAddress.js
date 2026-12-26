/**
 * The address the recipient picker offers for a wallet that is not open: its
 * newest unified address that no swap made. Never a transparent-only one; a
 * user who wants that address picks it in that wallet.
 */

/** Must match `swapAddressOf` in src/swap/shieldedPurchase.ts. */
function swapAddressOf(record) {
  if (!record || typeof record !== "object") return undefined;
  if (record.direction === "inbound") {
    return typeof record.destinationAddress === "string" && record.destinationAddress.startsWith("u1")
      ? record.destinationAddress
      : undefined;
  }
  return record.refundAddress;
}

/** The addresses a wallet's swaps made, removed swaps (their markers) included. */
function swapAddressesOf(records) {
  return new Set((Array.isArray(records) ? records : []).map(swapAddressOf).filter(Boolean));
}

/**
 * zingolib's unified addresses (`unified_addresses_json`) → the one to save, or
 * undefined. zingolib reports no Ironwood receiver, so an address counts as
 * shielded unless transparent is all it has.
 */
function pickSavedAddress(addresses, swapAddresses) {
  const candidates = (Array.isArray(addresses) ? addresses : []).filter(
    (a) =>
      typeof a?.encoded_address === "string" &&
      a.encoded_address.length > 0 &&
      !(a.has_transparent && !a.has_orchard && !a.has_sapling) &&
      !swapAddresses.has(a.encoded_address),
  );
  candidates.sort((a, b) => (b.address_index ?? 0) - (a.address_index ?? 0));
  return candidates[0]?.encoded_address;
}

/**
 * One queue for the native background slot. Sync all drives the slot from the
 * renderer, one call at a time, so main tracks whether it holds a wallet there;
 * a saved-address read runs whole between those calls, and only while the slot
 * is free.
 */
function createBackgroundSlot() {
  let queue = Promise.resolve();
  let held = false;
  const enqueue = (task) => {
    const run = queue.then(task, task);
    queue = run.catch(() => {});
    return run;
  };
  return {
    /** Sync all opening a wallet in the slot. */
    open: (task) =>
      enqueue(async () => {
        const result = await task();
        held = true;
        return result;
      }),
    /** Sync all done with the slot. */
    close: (task) =>
      enqueue(async () => {
        try {
          return await task();
        } finally {
          held = false;
        }
      }),
    /** A read of its own; skipped (false) while Sync all holds the slot. */
    borrow: (task) =>
      enqueue(async () => {
        if (held) return false;
        await task();
        return true;
      }),
  };
}

module.exports = { swapAddressOf, swapAddressesOf, pickSavedAddress, createBackgroundSlot };
