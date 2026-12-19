import { IRONWOOD_RECEIVER_LABEL } from "../constants/ironwood";
import {
  AddressKindEnum,
  BlockExplorerEnum,
  UnifiedAddressClass,
  ValueTransferKindEnum,
  ValueTransferStatusEnum,
} from "../components/appstate";
import randomColor from "randomcolor";

import { native, shell } from "../electronBridge";
import { ServerChainNameEnum } from "../components/appstate";
import type { FiatValue } from "../price/fiatCurrencies";

export const NO_CONNECTION: string = "Could not connect to the Server";

/** The kind a payment to an address reaches: `pq` is a post-quantum transparent receiver. */
export type AddressDisplayKind = "unified" | "transparent" | "pq" | "tex" | "sapling";

/** The kind a payment reaches, from an address's parsed kind and receivers. */
export const displayKindOf = (info: {
  kind: AddressKindEnum;
  receivers: string[];
  transparentReceiver?: "p2pkh" | "p2sh" | "pq_p2sh";
}): AddressDisplayKind => {
  if (info.kind === AddressKindEnum.tex) return "tex";
  if (info.kind === AddressKindEnum.transparent) return "transparent";
  if (info.kind === AddressKindEnum.sapling) return "sapling";
  if (info.receivers.includes("orchard") || !info.receivers.includes("transparent")) return "unified";
  return info.transparentReceiver === "pq_p2sh" ? "pq" : "transparent";
};

/** Whether a payment of this kind puts its address and amount on the chain. */
export const isPublicKind = (kind: AddressDisplayKind | undefined): boolean =>
  kind === "transparent" || kind === "pq" || kind === "tex";

export default class Utils {
  // recover the var from the Global CSS.
  /**
   * A palette colour as a string JavaScript can hold.
   *
   * Not the way to colour something. `var(--color-error)` written straight
   * into a style is, because the browser resolves it and keeps resolving it;
   * this reads the computed value once, at the moment it is called, so a
   * colour taken this way is frozen until the component renders again. With
   * one fixed palette that is the same colour either way, which is exactly why
   * two idioms lived side by side for so long — and why the day a second
   * palette arrives, whichever call sites still use this would keep painting
   * the old one.
   *
   * It earns its place where the value cannot be a CSS function: a canvas the
   * chart library paints on, or a component prop that may end up as an SVG
   * presentation attribute. Six call sites, and they are the only ones.
   */
  static getCssVariable(variableName: string): string {
    return getComputedStyle(document.documentElement).getPropertyValue(variableName).trim();
  }

  static VTTypeWithConfirmations(
    type: ValueTransferKindEnum | "",
    status: ValueTransferStatusEnum | "",
    confirmations: number,
  ): string {
    return status === ValueTransferStatusEnum.failed && type === ValueTransferKindEnum.sent
      ? "Send"
      : status === ValueTransferStatusEnum.failed && type === ValueTransferKindEnum.shield
        ? "Shield"
        : status === ValueTransferStatusEnum.failed && type === ValueTransferKindEnum.received
          ? "Receive"
          : type === ValueTransferKindEnum.sent && confirmations === 0
            ? "...Sending..."
            : type === ValueTransferKindEnum.sent && confirmations > 0
              ? "Sent"
              : type === ValueTransferKindEnum.received && confirmations === 0
                ? "...Receiving..."
                : type === ValueTransferKindEnum.received && confirmations > 0
                  ? "Received"
                  : type === ValueTransferKindEnum.memoToSelf && confirmations === 0
                    ? "...Sending to self..."
                    : type === ValueTransferKindEnum.memoToSelf && confirmations > 0
                      ? "Memo to self"
                      : type === ValueTransferKindEnum.sendToSelf && confirmations === 0
                        ? "...Sending to self..."
                        : type === ValueTransferKindEnum.sendToSelf && confirmations > 0
                          ? "Send to self"
                          : type === ValueTransferKindEnum.texDeshield && confirmations === 0
                            ? "...Sending to self..."
                            : type === ValueTransferKindEnum.texDeshield && confirmations > 0
                              ? "TEX first step"
                              : type === ValueTransferKindEnum.shield && confirmations === 0
                                ? "...Shielding..."
                                : type === ValueTransferKindEnum.shield && confirmations > 0
                                  ? "Shield"
                                  : type === ValueTransferKindEnum.rejection && confirmations === 0
                                    ? "...Sending..."
                                    : type === ValueTransferKindEnum.rejection && confirmations > 0
                                      ? "Rejection"
                                      : type === ValueTransferKindEnum.migration && confirmations === 0
                                        ? "...Migrating..."
                                        : type === ValueTransferKindEnum.migration && confirmations > 0
                                          ? "Migration"
                                          : type === ValueTransferKindEnum.swap
                                            ? "Swap"
                                            : "";
  }

  /**
   * The head and tail of a long string with an ellipsis between them, and the
   * string itself when it is not long enough for that to help.
   *
   * The two slices are taken from opposite ends, so a string shorter than
   * twice `numChars` makes them overlap and the shared middle is printed
   * twice — a short address came out reading as two copies of itself with
   * dots in between. At exactly twice, nothing is repeated but the result is
   * three characters longer than what it replaced.
   *
   * So the abbreviation only happens once it is actually an abbreviation:
   * past both slices plus the ellipsis that joins them.
   */
  static trimToSmall(addr?: string, numChars?: number): string {
    if (!addr) {
      return "";
    }
    const trimSize: number = numChars || 5;
    const ELLIPSIS = "...";
    if (addr.length <= trimSize * 2 + ELLIPSIS.length) {
      return addr;
    }
    return `${addr.slice(0, trimSize)}${ELLIPSIS}${addr.slice(addr.length - trimSize)}`;
  }

  static async getAddressChainName(addr: string): Promise<string | undefined> {
    if (!addr) return undefined;
    try {
      const resultParse: string = await native.parse_address(addr);
      if (!resultParse) return undefined;
      let parsed;
      try {
        parsed = JSON.parse(resultParse);
      } catch {
        return undefined;
      }
      if (parsed?.status === "success" && parsed?.chain_name) {
        return parsed.chain_name as string;
      }
      return undefined;
    } catch {
      return undefined;
    }
  }

  /** The kind a payment to an address of `currChain` reaches, undefined when it is no address of that chain. */
  static async getDisplayKind(
    addr: string,
    currChain: "" | ServerChainNameEnum,
  ): Promise<AddressDisplayKind | undefined> {
    const info = await Utils.getAddressInfo(addr, currChain);
    return info && displayKindOf(info);
  }

  static async getAddressKind(addr: string, currChain: "" | ServerChainNameEnum): Promise<AddressKindEnum | undefined> {
    return (await Utils.getAddressInfo(addr, currChain))?.kind;
  }

  /** The kind of an address of `currChain`, its receivers, its transparent receiver and its expiry. */
  static async getAddressInfo(
    addr: string,
    currChain: "" | ServerChainNameEnum,
  ): Promise<
    | {
        kind: AddressKindEnum;
        receivers: string[];
        transparentReceiver?: "p2pkh" | "p2sh" | "pq_p2sh";
        expiryHeight?: number;
        expiryTime?: number;
      }
    | undefined
  > {
    if (!addr) return;
    try {
      const resultParse: string = await native.parse_address(addr);
      if (!resultParse) {
        return;
      }

      let resultParseJSON;
      try {
        resultParseJSON = JSON.parse(resultParse);
      } catch (error) {
        console.error("parse-address", error);
        return;
      }

      if (
        resultParseJSON &&
        resultParseJSON.status &&
        resultParseJSON.status === "success" &&
        resultParseJSON.chain_name &&
        resultParseJSON.chain_name === currChain
      ) {
        return {
          kind: resultParseJSON.address_kind,
          receivers: resultParseJSON.receivers_available ?? [],
          transparentReceiver: resultParseJSON.transparent_receiver ?? undefined,
          expiryHeight: resultParseJSON.expiry_height ?? undefined,
          expiryTime: resultParseJSON.expiry_time ?? undefined,
        };
      } else {
        return;
      }
    } catch (error) {
      console.error(`Critical Error address kind ${error}`);
      return;
    }
  }

  /**
   * Human-readable display name for a network — used wherever the chain is
   * shown to the user (address book entries, server selector, dashboards…).
   * Single source of truth so we don't drift across components.
   * Returns an empty string for empty / undefined / unknown values so callers
   * can drop it straight into JSX without a guard.
   */
  static chainDisplayName(chain: string | undefined): string {
    switch (chain) {
      case ServerChainNameEnum.mainChainName:
        return "Mainnet";
      case ServerChainNameEnum.testChainName:
        return "Testnet";
      case ServerChainNameEnum.regtestChainName:
        return "Regtest";
      default:
        return "";
    }
  }

  /**
   * Tries each Zcash network in turn and returns the one for which `addr` parses
   * as a valid address. Used by the address-book migration (entries created
   * before chain tagging) to back-fill the `chain` field without guessing.
   * Returns null if no network recognizes the address — caller should fall back.
   */
  static async detectAddressChain(addr: string): Promise<ServerChainNameEnum | null> {
    if (!addr) return null;
    const chains: ServerChainNameEnum[] = [
      ServerChainNameEnum.mainChainName,
      ServerChainNameEnum.testChainName,
      ServerChainNameEnum.regtestChainName,
    ];
    for (const chain of chains) {
      const kind = await Utils.getAddressKind(addr, chain);
      if (kind !== undefined) return chain;
    }
    return null;
  }

  static isValidSaplingPrivateKey(key: string): boolean {
    return (
      new RegExp("^secret-extended-key-test[0-9a-z]{278}$").test(key) ||
      new RegExp("^secret-extended-key-main[0-9a-z]{278}$").test(key)
    );
  }

  static isValidSaplingViewingKey(key: string): boolean {
    return new RegExp("^zxviews[0-9a-z]{278}$").test(key);
  }

  // Convert to max 8 decimal places, and remove trailing zeros
  static maxPrecision(v: number): string {
    if (!v) return `${v}`;

    return v.toFixed(8);
  }

  static maxPrecisionTrimmed(v: number): string {
    let s: string = Utils.maxPrecision(v);
    if (!s) {
      return s;
    }

    while (s.indexOf(".") >= 0 && s.substr(s.length - 1, 1) === "0") {
      s = s.substr(0, s.length - 1);
    }

    if (s.substr(s.length - 1) === ".") {
      s = s.substr(0, s.length - 1);
    }

    return s;
  }

  static splitZecAmountIntoBigSmall(zecValue: number) {
    if (!zecValue) {
      return { bigPart: zecValue.toString(), smallPart: "" };
    }

    let bigPart: string = Utils.maxPrecision(zecValue);
    let smallPart: string = "";

    if (bigPart.indexOf(".") >= 0) {
      const decimalPart: string = bigPart.substr(bigPart.indexOf(".") + 1);
      if (decimalPart.length > 4) {
        smallPart = decimalPart.substr(4);
        bigPart = bigPart.substr(0, bigPart.length - smallPart.length);

        // Pad the small part with trailing 0s
        while (smallPart.length < 4) {
          smallPart += "0";
        }
      }
    }

    if (smallPart === "0000") {
      smallPart = "";
    }

    return { bigPart, smallPart };
  }

  static getReceivers(addr: UnifiedAddressClass): string[] {
    let receivers: string[] = [];

    if (addr.has_orchard) receivers.push(IRONWOOD_RECEIVER_LABEL);
    if (addr.has_sapling) receivers.push("Sapling");
    if (addr.has_transparent) receivers.push("Transparent");

    return receivers;
  }

  static splitStringIntoChunks(s: string, numChunks: number) {
    if (numChunks > s.length) return [s];
    if (s.length < 16) return [s];

    const chunkSize: number = Math.round(s.length / numChunks);
    const chunks: string[] = [];
    for (let i = 0; i < numChunks - 1; i++) {
      chunks.push(s.substr(i * chunkSize, chunkSize));
    }
    // Last chunk might contain un-even length
    chunks.push(s.substr((numChunks - 1) * chunkSize));

    return chunks;
  }

  static nextToAddrID: number = 0;

  static getNextToAddrID(): number {
    return Utils.nextToAddrID++;
  }

  static getDonationAddress(testnet: boolean): string {
    if (testnet) {
      return "";
    } else {
      return "";
    }
  }

  static getDefaultDonationAmount(testnet: boolean): number {
    return 0.1;
  }

  static getDefaultDonationMemo(testnet: boolean): string {
    return "Thanks for supporting Zingo!";
  }

  /** Writes `zecValue` ZEC in the fiat's currency at its price, `--` while either is missing. */
  static getZecToFiatString(fiat: FiatValue, zecValue?: number): string {
    if (!fiat.price || !zecValue) {
      return `${fiat.currency} --`;
    }
    if (fiat.price * zecValue < 0.01) {
      return `${fiat.currency} < 0.01`;
    }
    return `${fiat.currency} ${(fiat.price * zecValue).toFixed(2)}`;
  }

  /** Writes `zecValue` ZEC in USD at `price`, for prices zingolib keeps in USD. */
  static getZecToUsdString(price?: number, zecValue?: number): string {
    return Utils.getZecToFiatString({ currency: "USD", price: price ?? 0 }, zecValue);
  }

  /** Writes the price of one ZEC in the fiat's currency. */
  static getZecRateString(fiat: FiatValue): string {
    if (!fiat.price) return `${fiat.currency} --`;
    return `${fiat.currency} ${fiat.price.toFixed(2)} / ZEC`;
  }

  static utf16Split(s: string, chunksize: number): string[] {
    const ans: string[] = [];

    let current: string = "";
    let currentLen: number = 0;
    const a: string[] = [...s];
    for (let i = 0; i < a.length; i++) {
      // Each UTF-16 char will take upto 4 bytes when encoded
      const utf8len: number = a[i].length > 1 ? 4 : 1;

      // Test if adding it will exceed the size
      if (currentLen + utf8len > chunksize) {
        ans.push(current);
        current = "";
        currentLen = 0;
      }

      current += a[i];
      currentLen += utf8len;
    }

    if (currentLen > 0) {
      ans.push(current);
    }

    return ans;
  }

  // Deterministic bright colour keyed by an arbitrary string (e.g. a token
  // ticker). Same seed always yields the same colour, so a per-asset avatar
  // keeps a stable identity across re-renders instead of flickering a new
  // random colour each time.
  static generateColorFromSeed(seed: string): string {
    return randomColor({
      seed,
      luminosity: "bright",
      format: "hex",
    });
  }

  static getLabelColor(bgColor: string): string {
    // Remove the '#' if present.
    if (bgColor.startsWith("#")) {
      bgColor = bgColor.slice(1);
    }

    // Convert the hexadecimal color to its red, green, and blue components.
    const r: number = parseInt(bgColor.substring(0, 2), 16);
    const g: number = parseInt(bgColor.substring(2, 4), 16);
    const b: number = parseInt(bgColor.substring(4, 6), 16);

    // Calculate the brightness using the standard luminance formula.
    const brightness: number = (r * 299 + g * 587 + b * 114) / 1000;

    // If the brightness is greater than 128, return dark text (black); otherwise, return light text (white).
    return brightness > 128 ? "#000000" : "#FFFFFF";
  }

  /**
   * The user's chosen block explorer's URL for a Zcash transaction, or an
   * empty string when no explorer is configured. Returned rather than opened
   * so callers that need the URL itself, such as the swap trackers list, read
   * the same setting the History link obeys.
   */
  static zecExplorerTxUrl = (
    txid: string,
    chainName: ServerChainNameEnum | undefined,
    blockExplorer: BlockExplorerEnum,
    blockExplorerCustom: string,
  ): string => {
    const testnet = chainName === ServerChainNameEnum.testChainName;
    if (blockExplorer === BlockExplorerEnum.Zcashexplorer) {
      return testnet
        ? `https://testnet.zcashexplorer.app/transactions/${txid}`
        : `https://mainnet.zcashexplorer.app/transactions/${txid}`;
    }
    if (blockExplorer === BlockExplorerEnum.ZecBlock) {
      return testnet ? `https://testnet.zecblock.com/tx/${txid}` : `https://zecblock.com/tx/${txid}`;
    }
    if (blockExplorer === BlockExplorerEnum.Zexplorer) {
      return testnet ? `https://zexplorer.app/testnet/tx/${txid}` : `https://zexplorer.app/mainnet/tx/${txid}`;
    }
    // The txid rides in the fragment, which the browser never sends: the
    // lookup stays in the page. It indexes Mainnet only; Testnet takes
    // ZecBlock's regular explorer.
    if (blockExplorer === BlockExplorerEnum.ZecBlockPrivate) {
      return testnet ? `https://testnet.zecblock.com/tx/${txid}` : `https://private.zecblock.com/#tx=${txid}`;
    }
    if (blockExplorer === BlockExplorerEnum.ShieldedScan) {
      return testnet ? `https://testnet.shieldedscan.xyz/tx/${txid}` : `https://shieldedscan.xyz/tx/${txid}`;
    }
    if (blockExplorer === BlockExplorerEnum.Custom) {
      return `${blockExplorerCustom}${txid}`;
    }
    return "";
  };

  static openTxid = (
    txid: string,
    chainName: ServerChainNameEnum | undefined,
    blockExplorer: BlockExplorerEnum,
    blockExplorerCustom: string,
  ) => {
    const url = Utils.zecExplorerTxUrl(txid, chainName, blockExplorer, blockExplorerCustom);
    if (url) shell.openExternal(url);
  };

  static openAddress = (
    address: string,
    chainName: ServerChainNameEnum | undefined,
    blockExplorer: BlockExplorerEnum,
    blockExplorerCustom: string,
  ) => {
    if (blockExplorer === BlockExplorerEnum.Zcashexplorer) {
      if (chainName === ServerChainNameEnum.testChainName) {
        shell.openExternal(`https://testnet.zcashexplorer.app/search?qs=${address}`);
      } else {
        shell.openExternal(`https://mainnet.zcashexplorer.app/search?qs=${address}`);
      }
    } else if (blockExplorer === BlockExplorerEnum.ZecBlock) {
      if (chainName === ServerChainNameEnum.testChainName) {
        shell.openExternal(`https://testnet.zecblock.com/address/${address}`);
      } else {
        shell.openExternal(`https://zecblock.com/address/${address}`);
      }
    } else if (blockExplorer === BlockExplorerEnum.Zexplorer) {
      if (chainName === ServerChainNameEnum.testChainName) {
        shell.openExternal(`https://zexplorer.app/testnet/address/${address}`);
      } else {
        shell.openExternal(`https://zexplorer.app/mainnet/address/${address}`);
      }
    } else if (blockExplorer === BlockExplorerEnum.ShieldedScan) {
      if (chainName === ServerChainNameEnum.testChainName) {
        shell.openExternal(`https://testnet.shieldedscan.xyz/address/${address}`);
      } else {
        shell.openExternal(`https://shieldedscan.xyz/address/${address}`);
      }
    } else if (blockExplorer === BlockExplorerEnum.Custom) {
      shell.openExternal(`${blockExplorerCustom}${address}`);
    }
  };
}
