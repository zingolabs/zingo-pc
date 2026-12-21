import { useContext, useEffect, useRef, useState } from "react";
import { AddressKindEnum, ServerChainNameEnum, ToAddrClass } from "../appstate";
import { MAX_RECIPIENTS } from "../appstate/classes/SendPageStateClass";
import { ContextApp } from "../../context/ContextAppState";
import { native } from "../../electronBridge";
import { useI18n } from "../../i18n/i18n";
import Utils from "../../utils/utils";
import { userFacingError } from "../../utils/userFacingError";
import { scanPending } from "../../utils/scanPending";
import SendManyJsonType from "./components/SendManyJSONType";
import RecipientStatusType from "./components/RecipientStatusType";
import { recipientsToSendManyJSON } from "./components/getSendManyJSON";
import { limitToOwnNames, recheckZnsContacts, ZnsCheckType, ZnsRecheckType } from "./recheckZnsContacts";

export const ZATS_PER_ZEC: number = 10 ** 8;

// Long enough that typing an amount does not ask the wallet for a proposal on
// every keystroke.
const FEE_QUOTE_DEBOUNCE_MS: number = 300;
/** How long, and how many times, a fee quote that fails while zingolib scans a new block waits to be asked again. */
const FEE_SCAN_WAIT_MS: number = 2_500;
const FEE_SCAN_WAITS: number = 12;

/** How many times the names are looked up again when a recipient changes during the lookup. */
const RECHECK_ROUNDS: number = 3;

/** The recipients and the names they were reached by, to tell whether they changed. */
const reachKey = (toaddrs: ToAddrClass[]): string =>
  JSON.stringify(toaddrs.map((t: ToAddrClass) => [t.id, t.to, t.znsAlias]));

/**
 * Whether a payment may follow a name from `before` to `after`: `after` is
 * an address of this chain, and it keeps a unified address unified.
 */
async function mayMoveTo(before: string, after: string, chain: ServerChainNameEnum): Promise<boolean> {
  const [was, now] = await Promise.all([Utils.getAddressKind(before, chain), Utils.getAddressKind(after, chain)]);
  if (now === undefined) return false;
  return was !== AddressKindEnum.unified || now === AddressKindEnum.unified;
}

export const toZats = (amount: number): number => (Number.isFinite(amount) ? Math.round(amount * ZATS_PER_ZEC) : 0);

const trimSpendable = (value: number): number => {
  const trimmed: number = Number(Utils.maxPrecisionTrimmed(value));
  return trimmed < 0 ? 0 : trimmed;
};

/**
 * What the wallet can send to `address`, fee included. With no address yet
 * there is nothing to price a fee against, so it is the spendable balance.
 */
async function calculateSpendable(
  address: string,
  totalSpendableBalance: number,
): Promise<{ spendable: number; error: string }> {
  // transparent funds are not spendable.
  if (!address) {
    return { spendable: trimSpendable(totalSpendableBalance), error: "" };
  }
  try {
    const result: string = await native.get_spendable_balance_with_address(address);
    if (!result) {
      return { spendable: 0, error: "" };
    }
    const resultJSON = JSON.parse(result);
    const spendable: number = resultJSON.spendable_balance ? resultJSON.spendable_balance / ZATS_PER_ZEC : 0;
    return { spendable: trimSpendable(spendable), error: "" };
  } catch (error: any) {
    // Two audiences, two messages. The console keeps the context — which of
    // this screen's calls failed — because that is what a bug report needs.
    // The screen gets the wallet's own last clause, because the layers in
    // front of it describe how the renderer reaches the wallet and say
    // nothing about the user's money.
    console.error(`Critical Error calculate spendable ${error}`);
    return { spendable: 0, error: userFacingError(error) };
  }
}

/** The fee of the one transaction that pays every recipient. */
async function calculateSendFee(toaddrs: ToAddrClass[]): Promise<{ fee: number; error: string }> {
  try {
    const sendJson: SendManyJsonType[] = recipientsToSendManyJSON(toaddrs);
    // Proposing is how the fee is asked for, and zingolib stores the proposal
    // it answers with — see the `clear_proposal` in the finally.
    const result: string = await native.send(JSON.stringify(sendJson));
    if (!result) {
      return { fee: 0, error: "" };
    }
    const resultJSON = JSON.parse(result);
    if (resultJSON.error) {
      return { fee: 0, error: resultJSON.error };
    }
    return { fee: resultJSON.fee ? resultJSON.fee / ZATS_PER_ZEC : 0, error: "" };
  } catch (error: any) {
    console.error(`Critical Error calculate send fee ${error}`);
    return { fee: 0, error: userFacingError(error) };
  } finally {
    // The proposal this quote stored, and the sync pause it holds, are dropped
    // as soon as the fee has been read. The Send button proposes again when it
    // is pressed; this one was only ever a question.
    try {
      await native.clear_proposal();
    } catch (error) {
      console.error(`Error clearing the send quote proposal ${error}`);
    }
  }
}

// A quote is harmless, a send is not. A row with no amount and no memo pays a
// fee to deliver nothing — far more often a form left half filled than a
// choice — so Send waits for one or the other.
export const rowCarriesSomething = (r: ToAddrClass): boolean => r.amount > 0 || !!(r.memo || r.memoReplyTo);

type SendFlowArgs = {
  rows: ToAddrClass[];
  /** Each row's own verdict, keyed by the row's id. */
  rowStatuses: { [id: number]: RecipientStatusType };
  /** Hands back the rows a ZNS name moved. */
  replaceRows: (rows: ToAddrClass[]) => void;
  sendTransaction: (sendJson: SendManyJsonType[]) => Promise<string>;
  followZnsAlias: (chain: ServerChainNameEnum, alias: string, address: string) => void;
};

/**
 * Everything about a send that is not its form: what can be spent, the fee of
 * the batch, what stops it, the ZNS names asked again on the way to the
 * confirmation, and the send itself. The Send screen and the Dashboard's Quick
 * send both run through it, with the same confirmation.
 */
export function useSendFlow({ rows, rowStatuses, replaceRows, sendTransaction, followZnsAlias }: SendFlowArgs) {
  const { t } = useI18n();
  const { totalBalance, currentWallet, addressBook, mixnetView } = useContext(ContextApp);
  const serverChainName: ServerChainNameEnum = currentWallet
    ? currentWallet.chain_name
    : ServerChainNameEnum.mainChainName;

  const [sendFee, setSendFee] = useState<number>(0);
  const [sendFeeError, setSendFeeError] = useState<string>("");
  const [spendableError, setSpendableError] = useState<string>("");
  const [totalAmountAvailable, setTotalAmountAvailable] = useState<number>(0);
  const [modalIsOpen, setModalIsOpen] = useState<boolean>(false);
  // The ZNS names of the recipients, looked up again on the way to the
  // confirmation, and what that lookup found.
  const [checkingNames, setCheckingNames] = useState<boolean>(false);
  const [znsChecks, setZnsChecks] = useState<{ [id: number]: ZnsCheckType }>({});
  const [goneNames, setGoneNames] = useState<string[]>([]);
  const [newOwnerNames, setNewOwnerNames] = useState<string[]>([]);
  const [badAddressNames, setBadAddressNames] = useState<string[]>([]);

  // Asked about the first recipient whose address the wallet recognises: what
  // can be sent depends on where it goes, since a transparent destination
  // prices its fee differently. Keyed on that address alone, so typing amounts
  // does not refetch it.
  const spendableAddress: string =
    rows.find((r: ToAddrClass) => rowStatuses[r.id]?.addressKind !== undefined)?.to ?? "";

  /** The last maximum read for an address while zingolib had nothing left to scan. */
  const spendableAtTip = useRef<{ address: string; spendable: number }>({ address: "", spendable: 0 });
  useEffect(() => {
    let cancelled: boolean = false;
    (async () => {
      const { spendable, error } = await calculateSpendable(spendableAddress, totalBalance.totalSpendableBalance);
      const settled: boolean = (!error && spendable > 0) || !spendableAddress || !(await scanPending());
      if (cancelled) return;
      if (settled) {
        if (!error) spendableAtTip.current = { address: spendableAddress, spendable };
        setTotalAmountAvailable(spendable);
        setSpendableError(error);
        return;
      }
      const held = spendableAtTip.current;
      setTotalAmountAvailable(
        held.address === spendableAddress && held.spendable > 0
          ? held.spendable
          : trimSpendable(totalBalance.totalSpendableBalance),
      );
      setSpendableError("");
    })();
    return () => {
      cancelled = true;
    };
  }, [spendableAddress, totalBalance.totalSpendableBalance]);

  const totalZats: number = rows.reduce((sum: number, r: ToAddrClass) => sum + toZats(r.amount), 0);
  const totalAmount: number = totalZats / ZATS_PER_ZEC;
  const allRowsValid: boolean = rows.every((r: ToAddrClass) => rowStatuses[r.id]?.valid === true);
  // zip321 allows a zero-valued shielded output — a memo with no money in it is
  // a message — but refuses a zero-valued transparent one: "zero-valued
  // transparent outputs are disallowed by consensus". So the fee is quoted as
  // soon as the addresses are valid, except while a transparent recipient is
  // still at zero, where quoting would only bring that error back on the
  // keystroke that finished the address.
  const rowQuotable = (r: ToAddrClass): boolean => {
    if (r.amount > 0) {
      return true;
    }
    const kind: AddressKindEnum | undefined = rowStatuses[r.id]?.addressKind;
    return (
      r.amount === 0 &&
      !rowStatuses[r.id]?.publicReceiver &&
      (kind === AddressKindEnum.sapling || kind === AddressKindEnum.unified)
    );
  };
  const overCap: boolean = rows.length > MAX_RECIPIENTS;
  const batchOverSpendable: boolean = totalZats > toZats(totalAmountAvailable);
  const quotable: boolean =
    allRowsValid && rows.every(rowQuotable) && !overCap && !batchOverSpendable && !spendableError;

  // One quote for the whole batch, because the fee belongs to the transaction
  // rather than to any recipient. Cleared before the wait, so the Send button
  // never offers a fee quoted for a batch that has changed since.
  //
  // Only what the fee depends on asks again: who is paid and how much. ZIP 317
  // counts inputs and outputs, and every shielded output carries a memo field
  // whether it is filled or not, so typing a memo changes nothing. Keyed on the
  // whole batch it did, and the fee blinked out and back on every keystroke.
  const feeQuoteKey: string = JSON.stringify(rows.map((r: ToAddrClass) => [r.to, r.amount]));
  const latestToaddrs = useRef<ToAddrClass[]>(rows);
  latestToaddrs.current = rows;
  useEffect(() => {
    setSendFee(0);
    setSendFeeError("");
    if (!quotable) return;
    let cancelled: boolean = false;
    const timer = setTimeout(async () => {
      let { fee, error } = await calculateSendFee(latestToaddrs.current);
      for (let wait = 0; error && wait < FEE_SCAN_WAITS && !cancelled && (await scanPending()); wait++) {
        await new Promise((resolve) => setTimeout(resolve, FEE_SCAN_WAIT_MS));
        if (cancelled) return;
        ({ fee, error } = await calculateSendFee(latestToaddrs.current));
      }
      if (cancelled) return;
      setSendFee(fee);
      setSendFeeError(error);
    }, FEE_QUOTE_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [feeQuoteKey, quotable]);

  const resetQuote = () => {
    setSendFee(0);
    setSendFeeError("");
  };

  // One line for what stops the batch as a whole. A row's own problem stays on
  // the row; this is for the ones no single row is to blame for.
  let batchError: string = "";
  if (overCap) {
    batchError = t("sendscreen.over-cap", { max: MAX_RECIPIENTS, n: rows.length - MAX_RECIPIENTS });
  } else if (spendableError) {
    batchError = spendableError;
  } else if (rows.length > 1 && allRowsValid && batchOverSpendable) {
    batchError = t("sendscreen.over-spendable");
  } else if (sendFeeError) {
    batchError = sendFeeError;
  }

  const priced: boolean = sendFee > 0 && !sendFeeError;
  const pricing: boolean = quotable && !priced && !sendFeeError;
  const totalWithFee: number = (totalZats + toZats(sendFee)) / ZATS_PER_ZEC;
  const canSend: boolean = quotable && sendFee > 0 && !sendFeeError && rows.every(rowCarriesSomething);
  /** Ready, and the mixnet does not hold sends back. */
  const canReview: boolean = canSend && !mixnetView.sendBlocked;

  // A contact saved from a ZNS name holds where the name pointed then. When
  // the recipient was reached by that name, the name is asked again here (an
  // address alone never is), so a payment follows the owner to a new address
  // and the confirmation says it did; a name nobody holds any more stops it.
  const openModal = async () => {
    setCheckingNames(true);
    // The recipients stay editable during the lookup: a recipient changed
    // meanwhile is looked up again, and the review opens only on rows checked.
    let checked: ToAddrClass[] = [];
    let recheck: ZnsRecheckType | undefined;
    for (let round = 0; round < RECHECK_ROUNDS && !recheck; round++) {
      checked = latestToaddrs.current;
      const key: string = reachKey(checked);
      const found: ZnsRecheckType = await recheckZnsContacts(checked, addressBook, serverChainName);
      if (reachKey(latestToaddrs.current) === key) recheck = limitToOwnNames(checked, found);
    }
    if (!recheck) {
      setCheckingNames(false);
      return;
    }
    const { checks, moved, gone, newOwner } = recheck;
    const badAddress: string[] = [];
    await Promise.all(
      moved.map(async ({ id, alias, address }) => {
        const toAddr: ToAddrClass | undefined = checked.find((r: ToAddrClass) => r.id === id);
        if (toAddr && !(await mayMoveTo(toAddr.to, address, serverChainName)) && !badAddress.includes(alias)) {
          badAddress.push(alias);
        }
      }),
    );
    setCheckingNames(false);
    // The confirmation says so in place of the review, and offers no send.
    setGoneNames(gone);
    setNewOwnerNames(newOwner);
    setBadAddressNames(badAddress);
    if (gone.length > 0 || newOwner.length > 0 || badAddress.length > 0) {
      setModalIsOpen(true);
      return;
    }
    if (moved.length > 0) {
      // Only the address moves: the row keeps the name it was reached by.
      const current: ToAddrClass[] = latestToaddrs.current;
      moved.forEach(({ id, address }) => {
        const toAddr: ToAddrClass | undefined = current.find((r: ToAddrClass) => r.id === id);
        if (!toAddr) return;
        toAddr.to = address;
      });
      replaceRows(current.slice());
    }
    setZnsChecks(checks);
    setModalIsOpen(true);
  };

  const closeModal = () => {
    setModalIsOpen(false);
  };

  // Once the payment went out, the contacts follow their names to where it went.
  const sendAndFollowNames = async (sendJson: SendManyJsonType[]): Promise<string> => {
    const followed = rows.flatMap((toaddr: ToAddrClass) => {
      const check = znsChecks[toaddr.id];
      return check?.kind === "changed" ? [{ alias: check.alias, address: toaddr.to }] : [];
    });
    const txids = await sendTransaction(sendJson);
    if (txids) followed.forEach(({ alias, address }) => followZnsAlias(serverChainName, alias, address));
    return txids;
  };

  return {
    serverChainName,
    totalAmountAvailable,
    sendFee,
    totalZats,
    totalAmount,
    totalWithFee,
    allRowsValid,
    overCap,
    batchOverSpendable,
    quotable,
    priced,
    pricing,
    canSend,
    canReview,
    batchError,
    resetQuote,
    checkingNames,
    modalIsOpen,
    openModal,
    closeModal,
    znsChecks,
    goneNames,
    newOwnerNames,
    badAddressNames,
    sendAndFollowNames,
  };
}
