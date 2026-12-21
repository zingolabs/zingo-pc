import { AddressBookEntryClass, ServerChainNameEnum, ToAddrClass } from "../appstate";
import { isSameZnsAlias, resolveZnsAlias } from "../../utils/zns";
import type { ZnsResolveResult } from "../../utils/zns";

/** How long the lookup of one name may hold up opening the confirmation. */
const RECHECK_TIMEOUT_MS = 8000;

/** What the lookup right before a payment found for one recipient. */
export type ZnsCheckType =
  /**
   * The owner pointed the name away from the address the contact holds, or
   * the one it gave when typed. `height` is the block of that change.
   */
  | { kind: "changed"; alias: string; previous: string; typed?: boolean; height?: number }
  /** The resolver did not answer: the payment goes to the address saved. */
  | { kind: "unchecked"; alias: string };

export type ZnsRecheckType = {
  /** By recipient id. Recipients the name still points to are absent. */
  checks: { [id: number]: ZnsCheckType };
  /** Recipients whose address has to become the one the name points to now. */
  moved: { id: number; alias: string; address: string }[];
  /** Names nobody holds any more. The payment does not go ahead. */
  gone: string[];
  /**
   * Names claimed or bought again since the address the user had: someone
   * else holds them now. The payment does not go ahead.
   */
  newOwner: string[];
};

/**
 * The contact saved from a ZNS name that this recipient was reached by: by
 * that name only. An address, pasted or reached by another name, is never
 * matched to a contact by the address alone: whoever controls the contact's
 * name could otherwise point it elsewhere and take the payment with it.
 */
export const znsContactFor = (
  toaddr: ToAddrClass,
  addressBook: AddressBookEntryClass[],
  chain: ServerChainNameEnum,
): AddressBookEntryClass | undefined =>
  addressBook.find(
    (entry) =>
      entry.chain === chain && !!entry.znsAlias && !!toaddr.znsAlias && isSameZnsAlias(entry.znsAlias, toaddr.znsAlias),
  );

/**
 * Whether `entry` may be shown as the recipient at `address`, reached by
 * `name` or by no name. A contact saved from a ZNS name only names a
 * recipient reached by that same name: holding the same address is not
 * enough, since anyone can point a name at any address.
 */
export const namesRecipient = (entry: AddressBookEntryClass, address: string, name: string): boolean =>
  name
    ? isSameZnsAlias(entry.znsAlias ?? entry.address, name) || (!entry.znsAlias && entry.address === address)
    : entry.address === address;

/**
 * Keeps only what concerns the name each recipient was reached by. A check
 * or a move for any other name is dropped, so nothing here can send a
 * payment after a name the user did not use. A name nobody holds any more
 * still stops the payment: stopping is always safe.
 */
export const limitToOwnNames = (toaddrs: ToAddrClass[], recheck: ZnsRecheckType): ZnsRecheckType => {
  const reachedBy = (id: number, alias: string): boolean => {
    const toaddr: ToAddrClass | undefined = toaddrs.find((t: ToAddrClass) => t.id === id);
    return !!toaddr?.znsAlias && isSameZnsAlias(toaddr.znsAlias, alias);
  };
  const checks: ZnsRecheckType["checks"] = {};
  Object.entries(recheck.checks).forEach(([id, check]) => {
    if (reachedBy(Number(id), check.alias)) checks[Number(id)] = check;
  });
  return {
    checks,
    moved: recheck.moved.filter(({ id, alias }) => reachedBy(id, alias)),
    gone: recheck.gone,
    newOwner: recheck.newOwner,
  };
};

/**
 * Resolve again, skipping the cache, the name every recipient was reached by,
 * and compare it with the address the contact saved from it holds, or with
 * the address the name gave when it was typed. A recipient reached by no
 * name is paid as it is. Each name is asked once, all at the same time, each
 * bounded.
 */
export const recheckZnsContacts = async (
  toaddrs: ToAddrClass[],
  addressBook: AddressBookEntryClass[],
  chain: ServerChainNameEnum,
  resolve: (alias: string, chain: ServerChainNameEnum) => Promise<ZnsResolveResult> = (alias, c) =>
    resolveZnsAlias(alias, c, { fresh: true }),
  timeoutMs: number = RECHECK_TIMEOUT_MS,
): Promise<ZnsRecheckType> => {
  const named = toaddrs
    .filter((toaddr) => !!toaddr.znsAlias)
    .map((toaddr) => {
      const contact = znsContactFor(toaddr, addressBook, chain);
      return {
        toaddr,
        alias: contact?.znsAlias ?? toaddr.znsAlias,
        saved: contact?.address ?? toaddr.to,
        typed: !contact,
      };
    });

  const answers = new Map<string, ZnsResolveResult | null>();
  await Promise.all(
    [...new Set(named.map(({ alias }) => alias))].map(async (alias) => {
      const timeout = new Promise<null>((done) => setTimeout(() => done(null), timeoutMs));
      try {
        answers.set(alias, await Promise.race([resolve(alias, chain), timeout]));
      } catch {
        answers.set(alias, null);
      }
    }),
  );

  const result: ZnsRecheckType = { checks: {}, moved: [], gone: [], newOwner: [] };
  for (const { toaddr, alias, saved, typed } of named) {
    const answer = answers.get(alias);
    if (answer?.ok) {
      // A move of the payment is reported against the address shown,
      // otherwise against the one the contact holds.
      const previous: string = answer.address !== toaddr.to ? toaddr.to : saved;
      if (answer.address === previous) continue;
      if (answer.action === "CLAIM" || answer.action === "BUY") {
        if (!result.newOwner.includes(alias)) result.newOwner.push(alias);
        continue;
      }
      result.checks[toaddr.id] = {
        kind: "changed",
        alias,
        previous,
        ...(typed ? { typed } : {}),
        ...(answer.height ? { height: answer.height } : {}),
      };
      if (answer.address !== toaddr.to) result.moved.push({ id: toaddr.id, alias, address: answer.address });
    } else if (answer?.reason === "not-found") {
      if (!result.gone.includes(alias)) result.gone.push(alias);
    } else {
      result.checks[toaddr.id] = { kind: "unchecked", alias };
    }
  }
  return result;
};
