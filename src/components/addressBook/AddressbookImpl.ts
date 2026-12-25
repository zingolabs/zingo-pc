import path from "path";
import { AddressBookEntryClass, AddressTags, ServerChainNameEnum, WalletType, ZEC_SWAP_CHAIN } from "../appstate";
import Utils from "../../utils/utils";
import {
  extractZnsName,
  isSameZnsAlias,
  isZnsAlias,
  labelWithZnsAlias,
  resolveZnsAlias,
  znsAliasInLabel,
} from "../../utils/zns";
import type { ZnsResolveResult } from "../../utils/zns";
import { ipcRenderer, fs } from "../../electronBridge";
import { onChain } from "./onChain";

/** How long one ZNS lookup over Nym may take during the migration. */
const ZNS_MIGRATION_TIMEOUT_MS = 45000;

/** A resolution keyed by network and bare name, so `.zcash` and `.zec` meet. */
const znsKey = (chain: string | undefined, alias: string): string => `${chain ?? ""}:${extractZnsName(alias) ?? ""}`;

// Utility class to save / read the address book.
export default class AddressbookImpl {
  static async getFileName(): Promise<string> {
    const relativePath: string = await ipcRenderer.invoke("get-app-data-path");
    const dir: string = path.join(relativePath, "Zingo PC");
    if (!(await fs.existsSync(dir))) {
      await fs.promises.mkdir(dir);
    }
    const fileName: string = path.join(dir, "AddressBook.json");

    return fileName;
  }

  // Write the address book to disk
  static async writeAddressBook(ab: AddressBookEntryClass[]): Promise<void> {
    const fileName: string = await this.getFileName();

    await fs.promises.writeFile(fileName, JSON.stringify(ab));
  }

  // `swapChain` defaults to ZEC so the Address Book screen, which only ever
  // stores Zcash addresses, keeps calling this unchanged. The swap screen
  // passes the counterparty chain to save a Bitcoin or Ethereum contact.
  static addEntry(
    addressBook: AddressBookEntryClass[],
    label: string,
    address: string,
    chain: ServerChainNameEnum,
    swapChain: string = ZEC_SWAP_CHAIN,
    znsAlias?: string,
  ): AddressBookEntryClass[] {
    const updated = addressBook.concat(
      new AddressBookEntryClass(label, address, chain, swapChain, znsAlias?.trim().toLowerCase()),
    );
    AddressbookImpl.writeAddressBook(updated);
    return updated;
  }

  /**
   * Every Zcash contact on `chain` saved from `alias`, moved to `address`: the
   * owner pointed the name somewhere else and the user sent there.
   */
  static followZnsAlias(
    addressBook: AddressBookEntryClass[],
    chain: ServerChainNameEnum,
    alias: string,
    address: string,
  ): AddressBookEntryClass[] {
    let changed = false;
    const updated = addressBook.map((entry) => {
      if (!onChain(entry, chain) || !entry.znsAlias || !isSameZnsAlias(entry.znsAlias, alias)) return entry;
      if (entry.address === address) return entry;
      changed = true;
      return new AddressBookEntryClass(entry.label, address, entry.chain, entry.swapChain, entry.znsAlias);
    });
    if (!changed) return addressBook;
    AddressbookImpl.writeAddressBook(updated);
    return updated;
  }

  /**
   * `znsAlias` for the contacts saved from a name before the field existed,
   * read back from the "(pepe.zec)" their label ends with. Pure.
   */
  static backfillZnsAlias(entries: AddressBookEntryClass[]): { migrated: AddressBookEntryClass[]; changed: boolean } {
    let changed = false;
    const migrated = entries.map((entry) => {
      if (entry.znsAlias || (entry.swapChain ?? ZEC_SWAP_CHAIN) !== ZEC_SWAP_CHAIN || isZnsAlias(entry.address)) {
        return entry;
      }
      const alias = znsAliasInLabel(entry.label);
      if (!alias) return entry;
      changed = true;
      return new AddressBookEntryClass(entry.label, entry.address, entry.chain, entry.swapChain, alias);
    });
    return { migrated, changed };
  }

  /** Drops every entry of the given addresses, whatever its label. */
  static removeAddresses(addressBook: AddressBookEntryClass[], addresses: string[]): AddressBookEntryClass[] {
    const kept = addressBook.filter((i) => !addresses.includes(i.address));
    if (kept.length === addressBook.length) return addressBook;
    AddressbookImpl.writeAddressBook(kept);
    return kept;
  }

  /** The contact saved as `oldLabel`, rewritten in place: one write, so an edit cannot lose it. */
  static replaceEntry(
    addressBook: AddressBookEntryClass[],
    oldLabel: string,
    label: string,
    address: string,
    chain: ServerChainNameEnum,
    swapChain: string = ZEC_SWAP_CHAIN,
    znsAlias?: string,
  ): AddressBookEntryClass[] {
    const updated = addressBook.map((entry) =>
      entry.label === oldLabel
        ? new AddressBookEntryClass(label, address, chain, swapChain, znsAlias?.trim().toLowerCase())
        : entry,
    );
    AddressbookImpl.writeAddressBook(updated);
    return updated;
  }

  static removeEntry(addressBook: AddressBookEntryClass[], label: string): AddressBookEntryClass[] {
    const updated = addressBook.filter((i) => i.label !== label);
    AddressbookImpl.writeAddressBook(updated);
    return updated;
  }

  // One-shot back-fill of the `chain` and `swapChain` fields for entries
  // written by older app versions (or imported via the DMG→MAS / Import flows
  // from a pre-tag file). For real addresses we parse them to detect the
  // network deterministically; for ZNS aliases (`*.zcash`) we can't tell from
  // the alias alone, so we default to mainnet — the user can edit it later if
  // needed.
  //
  // `swapChain` is always 'ZEC' here: every entry that predates the field was
  // written when the address book held nothing but Zcash addresses.
  /**
   * Chain codes the address book used to save that SwapKit spells otherwise.
   * A contact saved under the old code matched no asset in the catalog, so
   * Swap To from it did nothing.
   */
  static readonly LEGACY_SWAP_CHAINS: Readonly<Record<string, string>> = {
    TRX: "TRON",
    GNOSIS: "GNO",
    MATIC: "POL",
  };

  static async migrateChainIfMissing(
    entries: AddressBookEntryClass[],
  ): Promise<{ migrated: AddressBookEntryClass[]; changed: boolean }> {
    let changed = false;
    const migrated: AddressBookEntryClass[] = [];
    for (const entry of entries) {
      if (entry.chain && entry.swapChain) {
        const renamed = AddressbookImpl.LEGACY_SWAP_CHAINS[entry.swapChain.toUpperCase()];
        if (renamed) {
          changed = true;
          migrated.push(new AddressBookEntryClass(entry.label, entry.address, entry.chain, renamed, entry.znsAlias));
        } else {
          migrated.push(entry);
        }
        continue;
      }
      changed = true;
      // A non-ZEC contact always arrives with both fields set, so anything
      // missing either one is a Zcash entry from before the split.
      let detected: ServerChainNameEnum | null = entry.chain ?? null;
      if (!detected) {
        detected = isZnsAlias(entry.address)
          ? ServerChainNameEnum.mainChainName
          : await Utils.detectAddressChain(entry.address);
      }
      migrated.push(
        new AddressBookEntryClass(
          entry.label,
          entry.address,
          detected ?? ServerChainNameEnum.mainChainName,
          entry.swapChain ?? ZEC_SWAP_CHAIN,
          entry.znsAlias,
        ),
      );
    }
    return { migrated, changed };
  }

  // Read the address book
  /**
   * Resolve the ZNS aliases still stored as contact addresses.
   *
   * Contacts used to store the alias itself, and every screen that labels a
   * transaction looks the label up by address, so a transaction to the
   * address a contact's alias resolves to showed no name. This is the lookup
   * half of moving those contacts to the address; `migrateZnsAliases` is the
   * other.
   *
   * Each name is asked once, however many contacts use it, and all of them at
   * the same time, each bounded, so a slow or unreachable resolver costs the
   * migration a few seconds at most. A name that does not resolve is simply
   * absent from the result: its contact stays as it is and is tried again at
   * the next start.
   */
  static async resolveStoredZnsAliases(
    entries: AddressBookEntryClass[],
    resolve: (alias: string, chain: ServerChainNameEnum) => Promise<ZnsResolveResult> = resolveZnsAlias,
    timeoutMs: number = ZNS_MIGRATION_TIMEOUT_MS,
  ): Promise<Map<string, string>> {
    const pending = new Map<string, { alias: string; chain: ServerChainNameEnum }>();
    for (const entry of entries) {
      if (!entry.chain || (entry.swapChain ?? ZEC_SWAP_CHAIN) !== ZEC_SWAP_CHAIN || !isZnsAlias(entry.address)) {
        continue;
      }
      const key = znsKey(entry.chain, entry.address);
      if (!pending.has(key)) pending.set(key, { alias: entry.address, chain: entry.chain });
    }

    const resolved = new Map<string, string>();
    await Promise.all(
      [...pending].map(async ([key, { alias, chain }]) => {
        const timeout = new Promise<null>((done) => setTimeout(() => done(null), timeoutMs));
        try {
          const result = await Promise.race([resolve(alias, chain), timeout]);
          if (result && result.ok) resolved.set(key, result.address);
        } catch (err) {
          console.log(`address book: resolving ${alias} failed`, err);
        }
      }),
    );
    return resolved;
  }

  /**
   * Contacts stored as a ZNS alias, rewritten to the address the alias
   * resolved to, with the alias kept at the end of the label.
   *
   * A contact whose alias is missing from `resolved` is left as it is. When
   * the address is already another contact on the same network, the alias
   * contact is folded into that one, which takes the alias into its label,
   * rather than leaving two contacts with one address: labels are looked up
   * by address, and the book removes a contact by label.
   *
   * Pure, and idempotent: a second run finds no aliases and changes nothing.
   */
  static migrateZnsAliases(
    entries: AddressBookEntryClass[],
    resolved: Map<string, string>,
  ): { migrated: AddressBookEntryClass[]; changed: boolean } {
    const addressKey = (chain: string | undefined, address: string) => `${chain ?? ""}|${address}`;
    const target = (entry: AddressBookEntryClass): string | undefined =>
      (entry.swapChain ?? ZEC_SWAP_CHAIN) === ZEC_SWAP_CHAIN && isZnsAlias(entry.address)
        ? resolved.get(znsKey(entry.chain, entry.address))
        : undefined;

    // Aliases waiting for a contact that already holds their address, by that
    // contact's network and address.
    const existing = new Set(entries.filter((e) => !isZnsAlias(e.address)).map((e) => addressKey(e.chain, e.address)));
    const folded = new Map<string, string[]>();
    for (const entry of entries) {
      const address = target(entry);
      if (!address) continue;
      const key = addressKey(entry.chain, address);
      if (existing.has(key)) folded.set(key, [...(folded.get(key) ?? []), entry.address]);
    }

    let changed = false;
    const migrated: AddressBookEntryClass[] = [];
    const placed = new Map<string, AddressBookEntryClass>();
    for (const entry of entries) {
      const address = target(entry);
      if (!address) {
        const aliases = isZnsAlias(entry.address) ? [] : (folded.get(addressKey(entry.chain, entry.address)) ?? []);
        const label = aliases.reduce((acc, alias) => labelWithZnsAlias(acc, alias), entry.label);
        if (label !== entry.label) changed = true;
        const kept = new AddressBookEntryClass(label, entry.address, entry.chain, entry.swapChain, entry.znsAlias);
        if (!isZnsAlias(entry.address)) placed.set(addressKey(entry.chain, entry.address), kept);
        migrated.push(kept);
        continue;
      }

      changed = true;
      const key = addressKey(entry.chain, address);
      if (existing.has(key)) continue; // folded into the contact that holds it
      const earlier = placed.get(key);
      if (earlier) {
        // Two aliases for one address: the first became the contact.
        earlier.label = labelWithZnsAlias(earlier.label, entry.address);
        continue;
      }
      const moved = new AddressBookEntryClass(
        labelWithZnsAlias(entry.label, entry.address),
        address,
        entry.chain,
        entry.swapChain,
        entry.address.trim().toLowerCase(),
      );
      placed.set(key, moved);
      migrated.push(moved);
    }
    return { migrated, changed };
  }

  static async readAddressBook(): Promise<AddressBookEntryClass[]> {
    const fileName: string = await this.getFileName();

    if (!(await fs.existsSync(fileName))) {
      return [] as AddressBookEntryClass[];
    }

    try {
      const raw = JSON.parse(await fs.promises.readFile(fileName));
      if (!Array.isArray(raw)) return [];
      const chained = await AddressbookImpl.migrateChainIfMissing(raw);
      const { migrated, changed: named } = AddressbookImpl.backfillZnsAlias(chained.migrated);
      if (chained.changed || named) {
        // Persist the back-filled entries so the migration runs only once.
        try {
          await AddressbookImpl.writeAddressBook(migrated);
        } catch (err) {
          console.error("address book migration write failed", err);
        }
      }
      return migrated;
    } catch (err) {
      console.log("address book", err);
      return [] as AddressBookEntryClass[];
    }
  }
}

/** The tags of the wallet `id`, as the wallet list holds them. */
export async function readAddressTags(id: number): Promise<AddressTags> {
  const found: WalletType[] = await ipcRenderer.invoke("wallets:get", id);
  return found[0]?.addressTags ?? {};
}

/** Replaces the tags of the wallet `id` and resolves the tags written. */
export async function writeAddressTags(id: number, tags: AddressTags): Promise<AddressTags> {
  return ipcRenderer.invoke("wallets:setAddressTags", id, tags);
}

/** The book the screens read: the contacts, then the tags of the open wallet marked own. */
export function bookWithTags(
  contacts: AddressBookEntryClass[],
  tags: AddressTags,
  chain: ServerChainNameEnum,
): AddressBookEntryClass[] {
  const own = Object.entries(tags).map(([address, { label }]) =>
    Object.assign(new AddressBookEntryClass(label, address, chain, ZEC_SWAP_CHAIN), { own: true }),
  );
  return [...contacts, ...own];
}

/** The name of an address: its tag and its contact joined by " / " when it has both. */
/** Every named address with its name, as addressName gives it. */
export function addressNames(book: AddressBookEntryClass[]): Map<string, string> {
  return new Map(book.map((e) => [e.address, addressName(book, e.address)] as const));
}

export function addressName(book: AddressBookEntryClass[], address: string): string {
  return [book.find((e) => e.own && e.address === address), book.find((e) => !e.own && e.address === address)]
    .map((e) => e?.label ?? "")
    .filter((label) => label.length > 0)
    .join(" / ");
}
