import React, { useContext, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { QRCodeCanvas } from "qrcode.react";
import { ArrowUpDownIcon, CheckIcon, ChevronDownIcon } from "lucide-react";
import { ContextApp } from "../../../context/ContextAppState";
import { useSwapService } from "../../../context/ContextSwapService";
import { useI18n } from "../../../i18n/i18n";
import routes from "../../../constants/routes.json";
import { ServerChainNameEnum } from "../../appstate";
import { SwapDirectionEnum } from "../../../swap/enums/SwapDirectionEnum";
import type { TokenEntryType } from "../../../swap/types/TokensResponseType";
import { ZcashURITarget } from "../../../utils/uris";
import { useCopy } from "../../common/useCopy";
import { isQuotableToken, isZecWrapper } from "../../swap/swapAssets";
import AssetPicker from "../../swap/AssetPicker";
import { contactTone } from "../../addressBook/contactKind";
import { shorten } from "../../history/components/TransferRow";
import Avatar from "../../ui/Avatar";
import Button from "../../ui/Button";
import { Card } from "../../ui/Card";
import Icon from "../../ui/Icon";
import IconButton from "../../ui/IconButton";
import TextField from "../../ui/TextField";
import styles from "../Dashboard.module.css";

type HeadProps = { title: string; dot?: string; link: string; onLink: () => void };

const PanelHead = ({ title, dot, link, onLink }: HeadProps) => (
  <div className={styles.cardHead}>
    <div className={styles.cardTitleRow}>
      {dot && <span className={styles.dot} style={{ background: dot }} />}
      <h2 className={styles.cardTitle}>{title}</h2>
    </div>
    <Button variant="text" size="small" onClick={onLink}>
      {link} →
    </Button>
  </div>
);

/** The wallet's first unified address, as a code to scan and text to copy. */
export const QuickReceive = () => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { addressesUnified } = useContext(ContextApp);
  const { copied, copy } = useCopy(1500);
  const address = (addressesUnified.find((a) => a.address_index === 0) ?? addressesUnified[0])?.encoded_address ?? "";

  return (
    <Card>
      <PanelHead
        title={t("dashboard.slot-receive")}
        dot="var(--fg-ironwood)"
        link={t("dashboard.all-addresses")}
        onLink={() => navigate(routes.RECEIVE)}
      />
      {address ? (
        <div className={styles.qrBox}>
          <div className={styles.qrPaper}>
            <QRCodeCanvas value={address} size={96} marginSize={0} aria-label={t("dashboard.qr-unified")} />
          </div>
          <div className={styles.qrCaption}>{t("dashboard.qr-unified")}</div>
          <div className={styles.copyRow}>
            <span className={styles.ellipsis}>{shorten(address)}</span>
            <Button
              variant="text"
              size="small"
              icon={copied ? CheckIcon : undefined}
              onClick={() => copy(address, t("history.addresscopied"))}
            >
              {t("settings.copy")}
            </Button>
          </div>
        </div>
      ) : (
        <div className={styles.emptyRow}>{t("dashboard.no-address")}</div>
      )}
    </Card>
  );
};

/** Pick a contact, type an amount and a memo, and Send opens with them filled in. */
export const QuickSend = () => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { addressBook, currentWallet, setSendTo, addressesUnified, addressesTransparent } = useContext(ContextApp);
  // Zcash contacts on this wallet's network, as the Address Book files them.
  const contacts = useMemo(
    () =>
      addressBook
        .filter(
          (e) =>
            !e.own &&
            ![...addressesUnified, ...addressesTransparent].some((a) => a.encoded_address === e.address) &&
            (e.swapChain ?? "ZEC") === "ZEC" &&
            (e.chain ?? ServerChainNameEnum.mainChainName) === currentWallet?.chain_name,
        )
        .slice(0, 3),
    [addressBook, currentWallet?.chain_name, addressesUnified, addressesTransparent],
  );
  const [address, setAddress] = useState<string>("");
  const [amount, setAmount] = useState<string>("");
  const [memo, setMemo] = useState<string>("");
  const picked = contacts.find((c) => c.address === address);

  const open = () => {
    const value = Number(amount);
    const target = new ZcashURITarget(address, Number.isFinite(value) && value > 0 ? value : undefined, undefined);
    if (memo) target.memoString = memo;
    setSendTo(target);
    navigate(routes.SEND);
  };

  return (
    <Card>
      <PanelHead
        title={t("dashboard.slot-send")}
        link={t("dashboard.full-send")}
        onLink={() => navigate(routes.SEND)}
      />
      <div className={styles.quickBody}>
        {contacts.length > 0 && (
          <div className={styles.miniContacts} role="group" aria-label={t("dashboard.quick-contacts")}>
            {contacts.map((c) => (
              <button
                key={c.address}
                type="button"
                aria-pressed={c.address === address}
                className={`${styles.miniContact} ${c.address === address ? styles.miniContactActive : ""}`}
                onClick={() => setAddress(c.address === address ? "" : c.address)}
                title={c.label}
              >
                <Avatar tone={contactTone(c.label)} name={c.label} />
                <span className={`${styles.ellipsis} ${styles.miniContactLabel}`}>{c.label}</span>
              </button>
            ))}
          </div>
        )}
        {picked ? (
          <div className={styles.widgetLabel}>
            <span className={styles.ellipsis}>{t("dashboard.quick-to", { name: picked.label })}</span>
            <span className={styles.ellipsis}>{shorten(picked.address)}</span>
          </div>
        ) : (
          <TextField
            aria-label={t("dashboard.quick-address")}
            placeholder={t("dashboard.quick-address")}
            mono
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
        )}
        <TextField
          aria-label={t("dashboard.quick-amount")}
          placeholder={t("dashboard.quick-amount")}
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <TextField
          aria-label={t("dashboard.quick-memo")}
          placeholder={t("dashboard.quick-memo")}
          value={memo}
          onChange={(e) => setMemo(e.target.value)}
        />
        <Button variant="primary" disabled={!address.trim()} onClick={open}>
          {t("dashboard.open-send")} →
        </Button>
      </div>
    </Card>
  );
};

const DEFAULT_TOKEN = "BTC.BTC";

/** Pick the other asset, the way round and the amount, and Swap opens with them filled in. */
export const QuickSwap = () => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { setSwapTo } = useContext(ContextApp);
  const swapService = useSwapService();
  const [direction, setDirection] = useState<SwapDirectionEnum>(SwapDirectionEnum.Outbound);
  const [tokens, setTokens] = useState<TokenEntryType[] | null>(null);
  const [token, setToken] = useState<TokenEntryType | null>(null);
  const [amount, setAmount] = useState<string>("");
  const [picking, setPicking] = useState<boolean>(false);
  const outbound = direction === SwapDirectionEnum.Outbound;

  // The catalog of this direction, as the Swap screen filters it.
  useEffect(() => {
    if (!swapService) return;
    let live = true;
    setTokens(null);
    swapService
      .listRoutableTokens(outbound ? "outbound" : "inbound")
      .then((all) => {
        if (!live) return;
        const catalog = all.filter((x) => isQuotableToken(x) && !(outbound && isZecWrapper(x)));
        setTokens(catalog);
        setToken(
          (cur) =>
            catalog.find((x) => x.identifier === cur?.identifier) ??
            catalog.find((x) => x.identifier === DEFAULT_TOKEN) ??
            catalog[0] ??
            null,
        );
      })
      .catch(() => live && setTokens([]));
    return () => {
      live = false;
    };
  }, [swapService, outbound]);

  const open = () => {
    if (token) {
      setSwapTo({
        address: "",
        swapChain: token.chain,
        swapKitId: token.identifier,
        direction,
        amount: amount || undefined,
      });
    }
    navigate(routes.SWAP);
  };

  const tokenPill = (
    <Button
      variant="secondary"
      size="small"
      disabled={!tokens || tokens.length === 0}
      onClick={() => setPicking(true)}
      aria-label={t("dashboard.quick-asset")}
    >
      {token?.ticker ?? token?.symbol ?? "…"}
      <Icon icon={ChevronDownIcon} size="sm" />
    </Button>
  );
  const zecPill = <span className={styles.poolsCount}>ZEC</span>;

  return (
    <Card>
      <PanelHead
        title={t("dashboard.slot-swap")}
        link={t("dashboard.full-swap")}
        onLink={() => navigate(routes.SWAP)}
      />
      <div className={styles.quickBody}>
        <div className={styles.swapBox}>
          <div className={styles.swapBoxMain}>
            <span className={styles.widgetLabel}>{t("dashboard.quick-pay")}</span>
            <TextField
              aria-label={t("dashboard.quick-pay")}
              placeholder="0"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
          {outbound ? zecPill : tokenPill}
        </div>
        <IconButton
          icon={ArrowUpDownIcon}
          label={t("dashboard.quick-flip")}
          className={styles.swapFlip}
          onClick={() => setDirection(outbound ? SwapDirectionEnum.Inbound : SwapDirectionEnum.Outbound)}
        />
        <div className={styles.swapBox}>
          <div className={styles.swapBoxMain}>
            <span className={styles.widgetLabel}>{t("dashboard.quick-receive")}</span>
            <span className={styles.muted}>{t("dashboard.quote-in-swap")}</span>
          </div>
          {outbound ? tokenPill : zecPill}
        </div>
        <Button variant="primary" disabled={!token} onClick={open}>
          {t("dashboard.open-swap")} →
        </Button>
      </div>
      {tokens && (
        <AssetPicker
          tokens={tokens}
          selected={token}
          modalIsOpen={picking}
          closeModal={() => setPicking(false)}
          onSelect={(x) => {
            setToken(x);
            setPicking(false);
          }}
        />
      )}
    </Card>
  );
};

/** Which panel the right column shows, falling back where the wallet cannot use it. */
export const effectiveSlot = (
  slot: "server" | "receive" | "send" | "swap" | "none",
  readOnly: boolean,
  chain: string | undefined,
): "server" | "receive" | "send" | "swap" | "none" => {
  // A view-only wallet cannot spend, and SwapKit routes nothing off mainnet.
  if (readOnly && (slot === "send" || slot === "swap")) return "receive";
  if (slot === "swap" && chain !== ServerChainNameEnum.mainChainName) return "receive";
  return slot;
};
