import { ValueTransferClass, ValueTransferKindEnum, ValueTransferStatusEnum } from "../appstate";

/** The ends of an address people compare by eye, its "u1" or "zs1" included in the start. */
const HEAD = 6;
const TAIL = 4;

const isPayment = (vt: ValueTransferClass): boolean =>
  vt.type === ValueTransferKindEnum.sent && vt.status !== ValueTransferStatusEnum.failed && !!vt.address;

/** Every address this wallet has paid, each once. */
export const paidAddresses = (transfers: ValueTransferClass[]): string[] => [
  ...new Set(transfers.filter(isPayment).map((vt) => vt.address as string)),
];

/** How many transactions paid exactly this address, and when the latest one did, in seconds. */
export const paymentsTo = (address: string, transfers: ValueTransferClass[]): { count: number; last: number } => {
  const times = new Map(
    transfers.filter((vt) => isPayment(vt) && vt.address === address).map((vt) => [vt.txid, vt.time] as const),
  );
  return { count: times.size, last: Math.max(0, ...times.values()) };
};

/**
 * The known address this one can be mistaken for: another address with the same
 * start and end. Two unified addresses match so by chance about once in 10^12,
 * so it is nearly always an address made to be confused with the known one.
 */
export const lookalikeOf = (address: string, known: string[]): string | undefined =>
  address.length > HEAD + TAIL
    ? known.find(
        (other) =>
          other !== address &&
          other.slice(0, HEAD) === address.slice(0, HEAD) &&
          other.slice(-TAIL) === address.slice(-TAIL),
      )
    : undefined;
