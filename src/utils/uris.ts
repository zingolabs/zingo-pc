import Url from "url-parse";
import { Base64 } from "js-base64";

import Utils from "./utils";

import { AddressKindEnum, ServerChainNameEnum } from "../components/appstate";

export class ZcashURITarget {
  address?: string;
  amount?: number;
  label?: string;
  message?: string;
  memoBase64?: string;
  memoString?: string;
  /** Set by the app, never from a URI: the ZNS name of the contact being paid. */
  znsAlias?: string;

  // A default constructor that creates a basic Target
  constructor(address?: string, amount?: number, memo?: string) {
    this.address = address;
    this.amount = amount;
    this.memoString = memo;
  }
}

const KNOWN_FIELDS: ReadonlySet<string> = new Set(["address", "amount", "label", "memo", "message"]);

/**
 * Every recipient a zcash: URI names, in index order. ZIP 321 lets one request
 * carry several, paid together in one transaction. A plain address comes back
 * as the address itself, and anything malformed as a string starting "Error".
 */
export const parseZcashURITargets = async (
  uri: string,
  serverChainName: "" | ServerChainNameEnum,
): Promise<ZcashURITarget[] | string> => {
  if (!uri || uri === "") {
    return "Error: Bad URI";
  }

  // See if it is a straight address.
  let addressKind: AddressKindEnum | undefined = await Utils.getAddressKind(uri, serverChainName);
  if (addressKind !== undefined) {
    return uri;
  }

  const parsedUri = new Url(uri, true);
  if (!parsedUri || parsedUri.protocol !== "zcash:") {
    return "Error: Invalid URI or protocol";
  }

  const targets: Map<number, ZcashURITarget> = new Map();

  // The first address is special, it can be the "host" part of the URI
  const address: string = parsedUri.pathname;
  if (address) {
    addressKind = await Utils.getAddressKind(address, serverChainName);
    if (addressKind === undefined) {
      return `Error: "${address || ""}" was not a valid zcash address`;
    }
  }

  // Has to have at least 1 element
  const t = new ZcashURITarget();
  if (address) {
    t.address = address;
  }
  targets.set(0, t);

  // Go over all the query params
  const params = parsedUri.query;
  for (const [q, value] of Object.entries(params)) {
    const [qName, qIdxS, extra] = q.split(".");
    if (typeof extra !== "undefined") {
      return `Error: ${q} was not understood as a valid parameter`;
    }

    if (typeof value !== "string") {
      return `Error: Didn't understand param ${q}`;
    }

    // ZIP 321: a parameter this parser does not know is skipped, unless its
    // `req-` prefix says the payment depends on it.
    if (!KNOWN_FIELDS.has(qName.toLowerCase())) {
      if (qName.toLowerCase().startsWith("req-")) {
        return `Error: Unknown required parameter ${qName}`;
      }
      continue;
    }

    const qIdx: number = parseInt(qIdxS, 10) || 0;

    if (!targets.has(qIdx)) {
      targets.set(qIdx, new ZcashURITarget());
    }

    const target: ZcashURITarget | undefined = targets.get(qIdx);
    if (!target) {
      return `Error: Unknown index ${qIdx}`;
    }

    switch (qName.toLowerCase()) {
      case "address":
        if (typeof target.address !== "undefined") {
          return `Error: Duplicate param ${qName}`;
        }

        const addressKind: AddressKindEnum | undefined = await Utils.getAddressKind(value, serverChainName);
        if (addressKind === undefined) {
          return `Error: ${value} was not a recognized zcash address`;
        }
        target.address = value;
        break;
      case "label":
        if (typeof target.label !== "undefined") {
          return `Error: Duplicate param ${qName}`;
        }
        target.label = value;
        break;
      case "message":
        if (typeof target.message !== "undefined") {
          return `Error: Duplicate param ${qName}`;
        }
        target.message = value;
        break;
      case "memo":
        if (typeof target.memoBase64 !== "undefined") {
          return `Error: Duplicate param ${qName}`;
        }

        // Parse as base64
        try {
          target.memoString = Base64.decode(value);
          target.memoBase64 = value;
        } catch (e) {
          return `Error: Couldn't parse ${value} as base64`;
        }

        break;
      case "amount":
        if (typeof target.amount !== "undefined") {
          return `Error: Duplicate param ${qName}`;
        }
        const a: number = parseFloat(value);
        if (isNaN(a) || a < 0 || a > 21_000_000) {
          return `Error: Amount ${value} could not be parsed`;
        }

        target.amount = a;
        break;
    }
  }

  // Make sure everyone has at least an amount and address if there are multiple addresses
  if (targets.size > 1) {
    for (const [key, value] of targets) {
      if (typeof value.amount === "undefined") {
        return `Error: URI ${key} didn't have an amount`;
      }

      if (typeof value.address === "undefined") {
        return `Error: URI ${key} didn't have an address`;
      }
    }
  } else {
    // If there is only 1 entry, make sure it has at least an address
    if (!targets.get(0)) {
      return "Error: URI Should have at least 1 entry";
    }

    if (typeof targets.get(0)?.address === "undefined") {
      return `Error: URI ${0} didn't have an address`;
    }
  }

  // Convert to plain array
  const ans: (ZcashURITarget | undefined)[] = new Array(targets.size);
  targets.forEach((tgt, idx) => {
    ans[idx] = tgt;
  });

  if (ans.includes(undefined)) {
    return "Error: Some indexes were missing";
  }

  return ans as ZcashURITarget[];
};

/**
 * Only the first recipient a URI names, for a caller that pays one address.
 */
export const parseZcashURI = async (
  uri: string,
  serverChainName: "" | ServerChainNameEnum,
): Promise<ZcashURITarget | string> => {
  const parsed: ZcashURITarget[] | string = await parseZcashURITargets(uri, serverChainName);
  return typeof parsed === "string" ? parsed : parsed[0];
};
