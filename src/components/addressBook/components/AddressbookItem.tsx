import React, { useContext, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AccordionItemButton,
  AccordionItem,
  AccordionItemHeading,
  AccordionItemPanel,
} from "react-accessible-accordion";
import styles from "../Addressbook.module.css";
import cstyles from "../../common/Common.module.css";
import { AddressBookEntryClass, ServerChainNameEnum, ZEC_SWAP_CHAIN } from "../../appstate";
import { ZcashURITarget } from "../../../utils/uris";
import routes from "../../../constants/routes.json";
import Utils from "../../../utils/utils";
import { ContextApp } from "../../../context/ContextAppState";
import { isZnsAlias } from "../../../utils/zns";
import { useCopy } from "../../common/useCopy";
import { chainDisplayName } from "../../swap/chainDisplayName";
import { SwapDirectionEnum } from "../../../swap/enums/SwapDirectionEnum";
import { ChainBadge } from "../../common/ChainBadge";
import ContactQrModal from "./ContactQrModal";

type AddressBookItemProps = {
  item: AddressBookEntryClass;
  removeAddressBookEntry: (label: string) => void;
  // When true (parent shows "all networks"), the entry shows its chain inline
  // so the user can tell mainnet/testnet/regtest contacts apart at a glance.
  showChain?: boolean;
};

const AddressBookItemInternal: React.FC<AddressBookItemProps> = ({ item, removeAddressBookEntry, showChain }) => {
  const navigate = useNavigate();
  const context = useContext(ContextApp);
  const { readOnly, setSendTo, setSwapTo, currentWallet, addressesUnified, addressesTransparent } = context;
  const thisWallet = [...addressesUnified, ...addressesTransparent].some((a) => a.encoded_address === item.address);
  const [expandAddress, setExpandAddress] = useState<boolean>(false);
  const { copied, copy } = useCopy(1500);
  const [qrOpen, setQrOpen] = useState<boolean>(false);

  // A contact written before the field existed is a Zcash one: there was no way
  // to store anything else. The read migration stamps them, so this is only the
  // belt to that braces.
  const swapChain = item.swapChain ?? ZEC_SWAP_CHAIN;
  const isZecContact = swapChain === ZEC_SWAP_CHAIN;

  // "Send To" only makes sense when the active wallet is on the same network as
  // the contact — sending a mainnet address from a testnet wallet would fail.
  // The entry is still visible (when "Show all networks" is enabled) but the
  // action is hidden to avoid mistakes. A non-ZEC contact is never sendable
  // from here: this wallet holds no BTC to send.
  const sendIsAvailable = isZecContact && !!currentWallet && currentWallet.chain_name === item.chain;

  // The mirror image: only a non-ZEC contact can be the far side of a swap,
  // since ZEC is the fixed near side of every swap this wallet performs. Swaps
  // are mainnet-only, which is the same gate the menu entry uses.
  const swapIsAvailable = !isZecContact && !readOnly && currentWallet?.chain_name === ServerChainNameEnum.mainChainName;

  return (
    <AccordionItem
      key={item.label.replace(/\s/g, "")}
      className={`${cstyles.well} ${cstyles.margintopsmall}`}
      uuid={item.label.replace(/\s/g, "")}
    >
      <AccordionItemHeading>
        <AccordionItemButton className={cstyles.accordionHeader}>
          <div className={cstyles.flexspacebetween}>
            {/* The badge leads, so the chain reads off the list without the
                bracketed tag having to be found and parsed on every row. */}
            <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
              <ChainBadge chain={swapChain} size={24} />
              {item.label}
              {!!item.znsAlias && !item.label.toLowerCase().includes(item.znsAlias) && (
                <span className={`${cstyles.small} ${cstyles.sublight}`} style={{ marginLeft: 8 }}>
                  ZNS: {item.znsAlias}
                </span>
              )}
              {/* Which chain the address belongs to is the first thing that
                  matters now that the book holds more than Zcash, so a non-ZEC
                  contact always says so. The Zcash network only appears
                  alongside it when the parent is showing every network, which
                  is the only time it is ambiguous. */}
              {!isZecContact && (
                <span className={`${cstyles.small} ${cstyles.sublight}`} style={{ marginLeft: 8 }}>
                  [{chainDisplayName(swapChain) || swapChain}]
                </span>
              )}
              {isZecContact && showChain && item.chain && (
                <span className={`${cstyles.small} ${cstyles.sublight}`} style={{ marginLeft: 8 }}>
                  [{Utils.chainDisplayName(item.chain)}]
                </span>
              )}
              {thisWallet && (
                <span className={`${cstyles.small} ${cstyles.sublight}`} style={{ marginLeft: 8 }}>
                  This wallet
                </span>
              )}
            </div>
            {!!item.address && (
              <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                {copied && <span className={cstyles.highlight}>Copied!</span>}
                <div
                  role="button"
                  tabIndex={0}
                  aria-label="Copy address"
                  style={{ cursor: "pointer" }}
                  onClick={() => {
                    if (item.address) {
                      copy(item.address);
                      setExpandAddress(true);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      if (item.address) {
                        copy(item.address);
                        setExpandAddress(true);
                      }
                    }
                  }}
                >
                  <div style={{ display: "flex", flexDirection: "column", flexWrap: "wrap" }}>
                    {/* ZNS aliases are short and human-readable — show them in full
                      without any trimming, both collapsed and expanded. */}
                    {isZnsAlias(item.address) ? (
                      item.address
                    ) : (
                      <>
                        {!expandAddress && Utils.trimToSmall(item.address, 10)}
                        {expandAddress && (
                          <>
                            {item.address.length < 80
                              ? item.address
                              : Utils.splitStringIntoChunks(item.address, 3).map((item) => (
                                  <div key={item}>{item}</div>
                                ))}
                          </>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </AccordionItemButton>
      </AccordionItemHeading>
      <AccordionItemPanel>
        <div className={`${cstyles.well} ${styles.addressbookentrybuttons}`}>
          {!readOnly && sendIsAvailable && (
            <button
              type="button"
              className={cstyles.primarybutton}
              onClick={() => {
                setSendTo(new ZcashURITarget(item.address, undefined, undefined));
                navigate(routes.SEND);
              }}
            >
              Send To
            </button>
          )}
          {swapIsAvailable && (
            <button
              type="button"
              className={cstyles.primarybutton}
              onClick={() => {
                setSwapTo({ address: item.address, swapChain, direction: SwapDirectionEnum.Outbound });
                navigate(routes.SWAP);
              }}
            >
              Swap To
            </button>
          )}
          {/* The other way round: the contact's asset sold for ZEC, with the
              contact as the address a refund returns to. */}
          {swapIsAvailable && (
            <button
              type="button"
              className={cstyles.primarybutton}
              onClick={() => {
                setSwapTo({ address: item.address, swapChain, direction: SwapDirectionEnum.Inbound });
                navigate(routes.SWAP);
              }}
            >
              Swap From
            </button>
          )}
          {/* For another device to scan: a phone has no other way to read an
              address from this screen. A ZNS name is resolved by the app, so a
              code holding the name would scan as nothing a wallet can pay. */}
          {!!item.address && !isZnsAlias(item.address) && (
            <button type="button" className={cstyles.primarybutton} onClick={() => setQrOpen(true)}>
              Show QR
            </button>
          )}
          <button type="button" className={cstyles.primarybutton} onClick={() => removeAddressBookEntry(item.label)}>
            Delete
          </button>
        </div>
      </AccordionItemPanel>
      {qrOpen && (
        <ContactQrModal
          label={item.label}
          address={item.address}
          swapChain={swapChain}
          chainLabel={
            isZecContact
              ? `${chainDisplayName(ZEC_SWAP_CHAIN) || "Zcash"} · ${Utils.chainDisplayName(item.chain)}`
              : chainDisplayName(swapChain) || swapChain
          }
          modalIsOpen={qrOpen}
          closeModal={() => setQrOpen(false)}
        />
      )}
    </AccordionItem>
  );
};

export default AddressBookItemInternal;
