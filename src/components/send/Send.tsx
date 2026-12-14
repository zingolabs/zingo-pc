import React, { useCallback, useContext, useEffect, useRef, useState } from "react";
import styles from "./Send.module.css";
import {
  AddressKindEnum,
  ToAddrClass,
  SendPageStateClass,
  ValueTransferClass,
  ServerChainNameEnum,
  ValueTransferStatusEnum,
  TotalBalanceClass,
} from "../appstate";
import { MAX_RECIPIENTS } from "../appstate/classes/SendPageStateClass";
import Utils from "../../utils/utils";
import { isSameZnsAlias } from "../../utils/zns";
import { userFacingError } from "../../utils/userFacingError";
import { describeSendRoute } from "../../rpc/components/mixnetPresenter";
import { parseZcashURITargets, ZcashURITarget } from "../../utils/uris";
import SendManyJsonType from "./components/SendManyJSONType";
import ToAddrBox from "./components/ToAddrBox";
import SendConfirmModal from "./components/SendConfirmModal";
import { recheckZnsContacts, ZnsCheckType } from "./recheckZnsContacts";
import RecipientStatusType from "./components/RecipientStatusType";
import { ContextApp } from "../../context/ContextAppState";

import { native } from "../../electronBridge";
import { useShieldState } from "../shieldBalance/ShieldBalance";
import { recipientsToSendManyJSON } from "./components/getSendManyJSON";
import { ArrowRightIcon, ChevronDownIcon, ChevronUpIcon, PlusIcon, RouteIcon } from "lucide-react";
import Icon from "../ui/Icon";
import Screen from "../ui/Screen";
import { Card } from "../ui/Card";
import Button from "../ui/Button";
import { Badge } from "../ui/Badge";
import InfoTip from "../ui/InfoTip";
import AlertBanner from "../ui/AlertBanner";
import { useI18n } from "../../i18n/i18n";
import { scanPending } from "../../utils/scanPending";
import { useDiscreet } from "../common/useDiscreet";

const ZATS_PER_ZEC: number = 10 ** 8;

// ZIP 317's marginal fee: the most one more output can add to a transaction's
// fee. "Max" on a row leaves this much room for each of the other rows'
// outputs. An upper bound, so the figure errs toward a little left over rather
// than toward a batch that cannot be paid.
const MARGINAL_FEE_ZATS: number = 5_000;

// Long enough that typing an amount does not ask the wallet for a proposal on
// every keystroke.
const FEE_QUOTE_DEBOUNCE_MS: number = 300;
/** How long, and how many times, a fee quote that fails while zingolib scans a new block waits to be asked again. */
const FEE_SCAN_WAIT_MS: number = 2_500;
const FEE_SCAN_WAITS: number = 12;

const toZats = (amount: number): number => (Number.isFinite(amount) ? Math.round(amount * ZATS_PER_ZEC) : 0);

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

type SendProps = {
  sendTransaction: (sendJson: SendManyJsonType[]) => Promise<string>;
  setSendPageState: (sendPageState: SendPageStateClass) => void;
  /** Files the recipient under a name, without leaving the screen. */
  addAddressBookEntry: (
    label: string,
    address: string,
    chain: ServerChainNameEnum,
    swapChain?: string,
    znsAlias?: string,
  ) => void;
  /** Moves the contacts saved from a ZNS name to where the name points now. */
  followZnsAlias: (chain: ServerChainNameEnum, alias: string, address: string) => void;
};

const Send: React.FC<SendProps> = ({ sendTransaction, setSendPageState, addAddressBookEntry, followZnsAlias }) => {
  const context = useContext(ContextApp);
  const {
    addressesUnified,
    sendPageState,
    info,
    totalBalance,
    readOnly,
    fetchError,
    valueTransfers,
    currentWallet,
    addressBook,
    openConfirmModal,
    fiat,
    mixnetView,
  } = context;

  const { t } = useI18n();
  const { hide } = useDiscreet();
  const shield = useShieldState();

  const [modalIsOpen, setModalIsOpen] = useState<boolean>(false);
  const [privacyOpen, setPrivacyOpen] = useState<boolean>(false);
  // The ZNS names of the recipients, looked up again on the way to the
  // confirmation, and what that lookup found.
  const [checkingNames, setCheckingNames] = useState<boolean>(false);
  const [znsChecks, setZnsChecks] = useState<{ [id: number]: ZnsCheckType }>({});
  const [goneNames, setGoneNames] = useState<string[]>([]);
  const [sendFee, setSendFee] = useState<number>(0);
  const [sendFeeError, setSendFeeError] = useState<string>("");
  const [spendableError, setSpendableError] = useState<string>("");
  const [totalAmountAvailable, setTotalAmountAvailable] = useState<number>(0);
  const [tooltip, setTooltip] = useState<string>("");

  // Each row's own verdict, keyed by the row's id.
  const [rowStatuses, setRowStatuses] = useState<{ [id: number]: RecipientStatusType }>({});
  // The row being edited. The others fold to one line.
  const [activeId, setActiveId] = useState<number | null>(null);

  const rows: ToAddrClass[] = sendPageState.toaddrs;
  const serverChainName: ServerChainNameEnum = currentWallet
    ? currentWallet.chain_name
    : ServerChainNameEnum.mainChainName;

  useEffect(() => {
    let _tooltip: string = "";
    // set somePending as well here when I know there is something new in ValueTransfers
    const pending: number =
      valueTransfers.length > 0
        ? valueTransfers
            .filter((vt: ValueTransferClass) => vt.status !== ValueTransferStatusEnum.failed)
            .filter((vt: ValueTransferClass) => vt.confirmations >= 0 && vt.confirmations < 3).length
        : 0;
    // If there are unverified funds, then show a tooltip
    const unconfirmed: number = TotalBalanceClass.total(totalBalance) - TotalBalanceClass.confirmedTotal(totalBalance);
    const { bigPart, smallPart }: { bigPart: string; smallPart: string } =
      Utils.splitZecAmountIntoBigSmall(unconfirmed);

    if (unconfirmed > 0) {
      _tooltip = `Waiting for confirmation of ZEC ${bigPart + smallPart} with 3 block (approx 5 minutes)`;
    }
    if (unconfirmed === 0 && pending > 0) {
      _tooltip = `Waiting for confirmation with 3 block (approx 5 minutes)`;
    }
    setTooltip(_tooltip);
  }, [addressesUnified, totalBalance, valueTransfers]);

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
    return r.amount === 0 && (kind === AddressKindEnum.sapling || kind === AddressKindEnum.unified);
  };
  // A quote is harmless, a send is not. A row with no amount and no memo pays a
  // fee to deliver nothing — far more often a form left half filled than a
  // choice — so Send waits for one or the other.
  const rowCarriesSomething = (r: ToAddrClass): boolean => r.amount > 0 || !!(r.memo || r.memoReplyTo);
  const overCap: boolean = rows.length > MAX_RECIPIENTS;
  const batchOverSpendable: boolean = totalZats > toZats(totalAmountAvailable);
  // Another row while one has no address would only add an empty recipient.
  // Everything else a row can be missing — an amount, a memo, an amount that
  // does not parse — belongs to that row, shows in red on it, and does not stop
  // the batch from growing.
  const everyRowAddressed: boolean = rows.every((r: ToAddrClass) => !!r.to.trim());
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
  const latestToaddrs = useRef<ToAddrClass[]>(sendPageState.toaddrs);
  latestToaddrs.current = sendPageState.toaddrs;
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

  // A row that appears takes the focus: the one just added, or the last of the
  // several a payment request brought in.
  const previousRowCount = useRef<number>(rows.length);
  useEffect(() => {
    if (rows.length > previousRowCount.current) {
      setActiveId(rows[rows.length - 1].id);
    }
    previousRowCount.current = rows.length;
  }, [rows]);
  const activeRowId: number = rows.some((r: ToAddrClass) => r.id === activeId)
    ? (activeId as number)
    : rows[rows.length - 1].id;

  const setRowStatus = useCallback((id: number, status: RecipientStatusType) => {
    setRowStatuses((previous: { [id: number]: RecipientStatusType }) => {
      const current: RecipientStatusType | undefined = previous[id];
      if (current && current.valid === status.valid && current.addressKind === status.addressKind) {
        return previous;
      }
      return { ...previous, [id]: status };
    });
  }, []);

  const replaceRows = (toaddrs: ToAddrClass[]) => {
    const newState = new SendPageStateClass();
    newState.toaddrs = toaddrs.length > 0 ? toaddrs : [new ToAddrClass()];
    setSendPageState(newState);
  };

  // Rows are changed in place and the list handed back as a new state, the way
  // the single recipient always was: the card holds the same object, and reads
  // the new values off it.
  const updateRow = (id: number, change: (toaddr: ToAddrClass) => void) => {
    const toAddr: ToAddrClass | undefined = sendPageState.toaddrs.find((t: ToAddrClass) => t.id === id);
    if (!toAddr) return;
    change(toAddr);
    replaceRows(sendPageState.toaddrs.slice());
  };

  // A payment request pasted into a row fills that row with its first
  // recipient and adds the rest straight after it, in the request's order.
  const fillFromTargets = (id: number, targets: ZcashURITarget[]) => {
    const toaddrs: ToAddrClass[] = [];
    sendPageState.toaddrs.forEach((t: ToAddrClass) => {
      if (t.id !== id) {
        toaddrs.push(t);
        return;
      }
      targets.forEach((target: ZcashURITarget, i: number) => {
        const row: ToAddrClass = i === 0 ? t : new ToAddrClass();
        row.to = target.address ?? "";
        row.amount = target.amount ?? 0;
        row.memo = target.memoString ?? "";
        row.label = target.label ?? "";
        row.message = target.message ?? "";
        row.znsAlias = "";
        toaddrs.push(row);
      });
    });
    replaceRows(toaddrs);
  };

  const clearToAddrs = () => {
    setSendPageState(new SendPageStateClass());
    setRowStatuses({});
    setSendFee(0);
    setSendFeeError("");
  };

  // Clearing one recipient loses one line of typing. Clearing a batch loses
  // all of it, so that asks first.
  const requestClear = () => {
    const filled: number = rows.filter(ToAddrClass.hasContent).length;
    if (filled < 2) {
      clearToAddrs();
      return;
    }
    openConfirmModal(t("sendscreen.clear-title"), t("sendscreen.clear-body", { n: filled }), clearToAddrs, undefined, {
      label: t("sendscreen.clear"),
      danger: true,
    });
  };

  // Set when a recipient is added, so the screen scrolls down to it once drawn.
  const scrollToNewRow = useRef<boolean>(false);
  const listEndRef = useRef<HTMLButtonElement>(null);
  const addRecipient = () => {
    scrollToNewRow.current = true;
    replaceRows([...sendPageState.toaddrs, new ToAddrClass()]);
  };
  useEffect(() => {
    if (!scrollToNewRow.current) return;
    scrollToNewRow.current = false;
    listEndRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [rows.length]);

  const removeRecipient = (id: number) => {
    replaceRows(sendPageState.toaddrs.filter((t: ToAddrClass) => t.id !== id));
  };

  // Removing a recipient loses what was written into it, so that asks first.
  // An empty one has nothing to lose and goes straight away.
  const requestRemove = (toaddr: ToAddrClass, index: number) => {
    if (!ToAddrClass.hasContent(toaddr)) {
      removeRecipient(toaddr.id);
      return;
    }
    // The contact's name when the address is one, as the row shows it; the
    // alias only for an address the book does not know.
    const contact = addressBook.find(
      (ab) =>
        ab.chain === serverChainName &&
        (ab.address === toaddr.to || (!!toaddr.znsAlias && isSameZnsAlias(ab.address, toaddr.znsAlias))),
    );
    const who: string = toaddr.to ? ` (${contact?.label || toaddr.znsAlias || Utils.trimToSmall(toaddr.to, 5)})` : "";
    openConfirmModal(
      t("sendscreen.remove-title"),
      t("sendscreen.remove-body", { n: index + 1, who }),
      () => removeRecipient(toaddr.id),
      undefined,
      { label: t("sendscreen.remove"), danger: true },
    );
  };

  const updateToField = async (id: number, address: string | null, amount: string | null, memo: string | null) => {
    const toAddr: ToAddrClass | undefined = sendPageState.toaddrs.find((t: ToAddrClass) => t.id === id);
    if (!toAddr) return;
    if (address !== null) {
      // First, check if this is a URI
      const parsedUri: string | ZcashURITarget[] = await parseZcashURITargets(
        address.replace(/ /g, ""),
        serverChainName,
      );
      if (typeof parsedUri === "string") {
        const previous: string = toAddr.to;
        if (!parsedUri || parsedUri.toLowerCase().startsWith("error")) {
          // with error leave the same value
          toAddr.to = address.replace(/ /g, ""); // Remove spaces
        } else {
          // if it is string with no error, it is an address
          toAddr.to = parsedUri;
        }
        // A request's name and message described the address it came with.
        if (toAddr.to !== previous) {
          toAddr.label = "";
          toAddr.message = "";
        }
      } else {
        fillFromTargets(id, parsedUri);
        return;
      }
    }

    if (amount !== null) {
      // Check to see the new amount if valid
      const newAmount: number = parseFloat(amount);
      if (newAmount < 0 || newAmount > 21 * 10 ** 6) {
        return;
      }
      toAddr.amount = newAmount;
    }

    if (memo !== null) {
      toAddr.memo = memo;
    }

    replaceRows(sendPageState.toaddrs.slice());
  };

  const updateZnsAlias = (id: number, znsAlias: string) => {
    updateRow(id, (toAddr: ToAddrClass) => {
      toAddr.znsAlias = znsAlias;
    });
  };

  const setMaxAmount = (id: number, total: number) => {
    updateRow(id, (toAddr: ToAddrClass) => {
      toAddr.amount = Number(Utils.maxPrecisionTrimmed(total < 0 ? 0 : total));
    });
  };

  // What is left for one row: the spendable figure, less every other row's
  // amount, less room for the outputs those rows add to the fee.
  const maxForRow = (id: number): number => {
    const others: ToAddrClass[] = rows.filter((r: ToAddrClass) => r.id !== id);
    const othersZats: number = others.reduce((sum: number, r: ToAddrClass) => sum + toZats(r.amount), 0);
    const otherOutputs: number = recipientsToSendManyJSON(others.filter((r: ToAddrClass) => !!r.to)).length;
    const remainder: number = toZats(totalAmountAvailable) - othersZats - MARGINAL_FEE_ZATS * otherOutputs;
    return Math.max(0, remainder) / ZATS_PER_ZEC;
  };

  const duplicateOfIndex = (index: number): number | undefined => {
    const to: string = rows[index].to;
    if (!to) return undefined;
    const earlier: number = rows.findIndex((r: ToAddrClass) => r.to === to);
    return earlier < index ? earlier : undefined;
  };

  // Shielded outputs are encrypted, so an observer cannot tell who they pay or
  // how many there are. Transparent ones are public, and sharing a transaction
  // ties them to each other for anyone reading the chain.
  const transparentRecipients: number = rows.filter((r: ToAddrClass) => {
    const kind: AddressKindEnum | undefined = rowStatuses[r.id]?.addressKind;
    return kind === AddressKindEnum.transparent || kind === AddressKindEnum.tex;
  }).length;
  const shieldedRecipients: number =
    rows.filter((r: ToAddrClass) => rowStatuses[r.id]?.addressKind !== undefined).length - transparentRecipients;
  const mixedPrivacy: boolean = transparentRecipients > 0 && shieldedRecipients > 0;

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

  const canSend: boolean = quotable && sendFee > 0 && !sendFeeError && rows.every(rowCarriesSomething);

  // The recipients carrying nothing, numbered as the rows are: once everything
  // else is ready they are why Send stays disabled. Only in a batch, where a
  // folded row cannot say it and the open one can scroll out of view; a single
  // recipient says it beside its own amount, and the footer repeating it was
  // one warning shown twice.
  const emptyRecipients: number[] = rows
    .map((r: ToAddrClass, i: number) => (rowCarriesSomething(r) ? 0 : i + 1))
    .filter((n: number) => n > 0);
  let emptyRecipientsHint: string = "";
  if (quotable && rows.length > 1 && emptyRecipients.length > 0) {
    if (emptyRecipients.length === 1) {
      emptyRecipientsHint = t("sendscreen.empty-one", { n: emptyRecipients[0] });
    } else {
      const last = emptyRecipients[emptyRecipients.length - 1];
      emptyRecipientsHint = t("sendscreen.empty-many", { list: emptyRecipients.slice(0, -1).join(", "), last });
    }
  }

  // A contact saved from a ZNS name holds where the name pointed then. The
  // name is asked again here, so a payment follows the owner to a new address
  // and the confirmation says it did; a name nobody holds any more stops it.
  const openModal = async () => {
    setCheckingNames(true);
    const { checks, moved, gone } = await recheckZnsContacts(sendPageState.toaddrs, addressBook, serverChainName);
    setCheckingNames(false);
    // The confirmation says so in place of the review, and offers no send.
    setGoneNames(gone);
    if (gone.length > 0) {
      setModalIsOpen(true);
      return;
    }
    if (moved.length > 0) {
      moved.forEach(({ id, alias, address }) => {
        const toAddr: ToAddrClass | undefined = sendPageState.toaddrs.find((t: ToAddrClass) => t.id === id);
        if (!toAddr) return;
        toAddr.to = address;
        toAddr.znsAlias = alias;
      });
      replaceRows(sendPageState.toaddrs.slice());
    }
    setZnsChecks(checks);
    setModalIsOpen(true);
  };

  const closeModal = () => {
    setModalIsOpen(false);
  };

  // Once the payment went out, the contacts follow their names to where it went.
  const sendAndFollowNames = async (sendJson: SendManyJsonType[]): Promise<string> => {
    const followed = sendPageState.toaddrs.flatMap((toaddr: ToAddrClass) => {
      const check = znsChecks[toaddr.id];
      return check?.kind === "changed" ? [{ alias: check.alias, address: toaddr.to }] : [];
    });
    const txids = await sendTransaction(sendJson);
    if (txids) followed.forEach(({ alias, address }) => followZnsAlias(serverChainName, alias, address));
    return txids;
  };

  if (readOnly) {
    return (
      <Screen title={t("send.title")}>
        <Card>{t("sendscreen.watch-only")}</Card>
      </Screen>
    );
  }

  const zec = (amount: number): string => `${Utils.maxPrecisionTrimmed(amount)} ${info.currencyName}`;
  const fiatOf = (amount: number): string | null =>
    info.currencyName === "ZEC" && fiat.price > 0 && amount > 0 ? `≈ ${Utils.getZecToFiatString(fiat, amount)}` : null;

  // Any recipient whose address is known decides how private the send is.
  const anyKnownAddress: boolean = rows.some((r: ToAddrClass) => rowStatuses[r.id]?.addressKind !== undefined);
  const priced: boolean = sendFee > 0 && !sendFeeError;
  const pricing: boolean = quotable && !priced && !sendFeeError;
  const totalWithFee: number = (totalZats + toZats(sendFee)) / ZATS_PER_ZEC;
  const showClear: boolean = rows.length > 1 || rows.some(ToAddrClass.hasContent);

  // Over Nym, direct for this session, or waiting for the mixnet.
  const routeClass: string =
    mixnetView.statusKey === "mixnet.status.ready"
      ? styles.routeNym
      : mixnetView.statusKey === "mixnet.status.off"
        ? styles.routeDirect
        : styles.routeWait;
  const nymOn: boolean = mixnetView.statusKey !== "mixnet.status.off";
  const fromFiat: string | null = fiatOf(totalAmountAvailable);

  return (
    <Screen title={t("send.title")}>
      <SendConfirmModal
        sendPageState={sendPageState}
        totalBalance={totalBalance}
        info={info}
        sendTransaction={sendAndFollowNames}
        closeModal={closeModal}
        znsChecks={znsChecks}
        goneNames={goneNames}
        modalIsOpen={modalIsOpen}
        clearToAddrs={clearToAddrs}
        sendFee={sendFee}
        currencyName={info.currencyName}
      />

      {!!fetchError && !!fetchError.error && (
        <AlertBanner tone="danger">{fetchError.command + ": " + fetchError.error}</AlertBanner>
      )}

      <div className={styles.layout}>
        <div className={styles.recipients}>
          {rows.map((toaddr: ToAddrClass, index: number) => (
            <ToAddrBox
              key={toaddr.id}
              toaddr={toaddr}
              index={index}
              total={rows.length}
              collapsed={rows.length > 1 && toaddr.id !== activeRowId}
              onExpand={() => setActiveId(toaddr.id)}
              onRemove={rows.length > 1 ? () => requestRemove(toaddr, index) : undefined}
              duplicateOfIndex={duplicateOfIndex(index)}
              fiat={fiat}
              // An amount typed in USD follows the price only until the send is being confirmed.
              amountFrozen={modalIsOpen}
              updateToField={(address, amount, memo) => updateToField(toaddr.id, address, amount, memo)}
              updateZnsAlias={(znsAlias) => updateZnsAlias(toaddr.id, znsAlias)}
              fromAmount={totalAmountAvailable}
              maxAmount={maxForRow(toaddr.id)}
              setMaxAmount={(total) => setMaxAmount(toaddr.id, total)}
              fee={priced ? sendFee : 0}
              onStatusChange={(status) => setRowStatus(toaddr.id, status)}
              serverChainName={serverChainName}
              block={info.latestBlock >= info.walletHeight ? info.latestBlock : info.walletHeight}
              currencyName={info.currencyName}
              addAddressBookEntry={addAddressBookEntry}
            />
          ))}

          <button
            ref={listEndRef}
            type="button"
            className={styles.addRecipient}
            disabled={rows.length >= MAX_RECIPIENTS || !everyRowAddressed}
            title={
              rows.length >= MAX_RECIPIENTS
                ? t("sendscreen.up-to", { max: MAX_RECIPIENTS })
                : everyRowAddressed
                  ? undefined
                  : t("sendscreen.add-first")
            }
            onClick={addRecipient}
          >
            <Icon icon={PlusIcon} size="md" />
            {t("sendscreen.add-recipient")}
            <span className={styles.addCount}>
              {rows.length}/{MAX_RECIPIENTS}
            </span>
          </button>
        </div>

        <div className={styles.side}>
          <Card as="div" className={styles.summary}>
            <div className={styles.summaryHead}>
              <div className={styles.summaryTitle}>{t("sendscreen.available-to-send")}</div>
              <span className={styles.fromName}>{currentWallet?.alias}</span>
            </div>

            <div className={styles.from}>
              <div className={styles.fromAmount}>
                <span data-testid="send-spendable">
                  {hide(Utils.maxPrecisionTrimmed(totalAmountAvailable))}{" "}
                  <span className={styles.fromUnit}>{info.currencyName}</span>
                </span>
                {!!tooltip && <InfoTip label={t("dashboard.pending")}>{tooltip}</InfoTip>}
              </div>
              <div className={styles.fromSub}>
                {fromFiat ? `${fromFiat} · ${t("sendscreen.spendable-shielded")}` : t("sendscreen.spendable-shielded")}
              </div>
            </div>

            {/* Transparent funds cannot be paid out from here: they are shielded
              into this same wallet first. */}
            {shield.worthQuoting && (
              <div className={styles.noteWarn}>
                {t("sendscreen.transparent-note", { amount: zec(shield.confirmedTransparent) })}{" "}
                <button
                  type="button"
                  className={styles.noteAction}
                  disabled={!shield.canShield}
                  title={shield.priced ? t("dashboard.shield-fee", { fee: zec(shield.shieldFee) }) : undefined}
                  onClick={shield.handleShieldButton}
                >
                  {t("sendscreen.shield-it")}
                </button>
                {!shield.canShield && <div>{shield.heldBack}</div>}
              </div>
            )}
          </Card>

          <Card as="div" className={styles.summary}>
            <div className={`${styles.summaryHead} ${styles.summaryHeadRule}`}>
              <div className={styles.summaryTitle}>{t("sendscreen.summary")}</div>
              {showClear && (
                <Button variant="quiet" size="small" onClick={requestClear}>
                  {t("sendscreen.clear")}
                </Button>
              )}
            </div>

            <div className={styles.rows}>
              <div className={styles.row}>
                <span className={styles.rowKey}>
                  {rows.length === 1
                    ? t("sendscreen.recipients-one")
                    : t("sendscreen.recipients-many", { n: rows.length })}
                </span>
                <span className={styles.rowValue}>
                  {zec(totalAmount)}
                  {!!fiatOf(totalAmount) && <span className={styles.rowSub}>{fiatOf(totalAmount)}</span>}
                </span>
              </div>
              <div className={styles.row}>
                <span className={styles.rowKey}>{t("send.network-fee")}</span>
                <span className={styles.rowValue} data-testid="send-fee">
                  {priced ? (
                    zec(sendFee)
                  ) : pricing ? (
                    <span className={styles.feeSkeleton} aria-label={t("sendscreen.calculating-fee")} />
                  ) : (
                    "—"
                  )}
                </span>
              </div>
              {anyKnownAddress && mixedPrivacy ? (
                <div className={styles.privacy}>
                  <button
                    type="button"
                    className={`${styles.row} ${styles.privacyToggle}`}
                    aria-expanded={privacyOpen}
                    onClick={() => setPrivacyOpen(!privacyOpen)}
                  >
                    <span className={styles.rowKey}>{t("sendscreen.privacy")}</span>
                    <span className={styles.privacyValue}>
                      <Badge tone="transparent">{t("sendscreen.privacy-mixed", { n: transparentRecipients })}</Badge>
                      <Icon icon={privacyOpen ? ChevronUpIcon : ChevronDownIcon} size="sm" />
                    </span>
                  </button>
                  {privacyOpen && (
                    <div className={styles.privacyDetails}>
                      <div className={styles.privacyLine}>
                        <span className={styles.privacyShielded}>
                          {shieldedRecipients === 1
                            ? t("sendscreen.privacy-shielded-one")
                            : t("sendscreen.privacy-shielded", { n: shieldedRecipients })}
                        </span>
                        <span>{t("sendscreen.privacy-shielded-sub")}</span>
                      </div>
                      <div className={styles.privacyLine}>
                        <span className={styles.privacyTransparent}>
                          {transparentRecipients === 1
                            ? t("sendscreen.privacy-transparent-one")
                            : t("sendscreen.privacy-transparent", { n: transparentRecipients })}
                        </span>
                        <span>{t("sendscreen.privacy-transparent-sub")}</span>
                      </div>
                      <p className={styles.privacyNote}>{t("sendscreen.privacy-mixed-note")}</p>
                    </div>
                  )}
                </div>
              ) : (
                anyKnownAddress && (
                  <div className={styles.row}>
                    <span className={styles.rowKey}>{t("sendscreen.privacy")}</span>
                    <span className={styles.rowValue}>
                      {transparentRecipients > 0 ? (
                        <Badge tone="transparent">{t("sendscreen.public-recipient")}</Badge>
                      ) : (
                        <Badge tone="accent">{t("sendscreen.fully-shielded")}</Badge>
                      )}
                    </span>
                  </div>
                )
              )}
              <div className={`${styles.row} ${styles.rowTotal}`}>
                <span className={styles.rowKey}>{t("send.total")}</span>
                <span className={styles.rowValue}>
                  {priced ? zec(totalWithFee) : `— ${info.currencyName}`}
                  {priced && !!fiatOf(totalWithFee) && <span className={styles.rowSub}>{fiatOf(totalWithFee)}</span>}
                </span>
              </div>
            </div>

            {/* Always shown: only two of its four states are a problem, and the
              other two are just the route the send will take. */}
            <div className={`${styles.route} ${routeClass}`}>
              <Icon icon={RouteIcon} size="sm" />
              <span>{describeSendRoute(mixnetView)}</span>
            </div>

            <Button
              variant={nymOn ? "nym" : "primary"}
              className={styles.reviewButton}
              disabled={!canSend || mixnetView.sendBlocked}
              busy={checkingNames}
              onClick={openModal}
            >
              {checkingNames ? t("sendscreen.checking-names") : t("sendscreen.review-send")}
              {!checkingNames && <Icon icon={ArrowRightIcon} size="md" />}
            </Button>

            {/* What stops the batch as a whole, and what the batch says about
              itself. A row's own problem stays on the row. */}
            {(!!batchError || !!emptyRecipientsHint || transparentRecipients >= 2 || pricing || shield.anyPending) && (
              <div className={styles.reasons}>
                {!!batchError && <div className={styles.reasonErr}>{batchError}</div>}
                {!!emptyRecipientsHint && <div className={styles.reasonWarn}>{emptyRecipientsHint}</div>}
                {transparentRecipients >= 2 && (
                  <div className={styles.reasonWarn}>{t("sendscreen.linked", { n: transparentRecipients })}</div>
                )}
                {pricing && !batchError && <div>{t("sendscreen.calculating-fee")}</div>}
                {shield.anyPending && <div>{t("dashboard.pending-warning")}</div>}
              </div>
            )}
          </Card>
        </div>
      </div>
    </Screen>
  );
};

export default Send;
