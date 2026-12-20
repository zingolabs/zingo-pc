import React, { useContext, useEffect, useMemo, useState } from "react";
import { ContextApp } from "../../context/ContextAppState";
import { useI18n } from "../../i18n/i18n";
import {
  buildZnsClaimUri,
  checkZnsAvailability,
  claimAmount,
  claimNameOf,
  claimsIn,
  isClaimName,
  PRICE_MARGIN,
  ZnsAvailability,
  ZnsTerm,
} from "../../utils/znsMint";
import { openPayURI } from "../sideBar/menuBridge";
import AlertBanner from "../ui/AlertBanner";
import Button from "../ui/Button";
import { Card } from "../ui/Card";
import { DetailList, DetailRow } from "../ui/DetailList";
import Screen from "../ui/Screen";
import Segmented from "../ui/Segmented";
import TextField, { FieldTone } from "../ui/TextField";
import ClaimRow from "./components/ClaimRow";
import styles from "./MyName.module.css";

/** How long the field waits after the last keystroke before it checks a name. */
const CHECK_MS = 400;
/** How soon a check that got no answer is made again. */
const RETRY_MS = 3000;

type TermKey = "1" | "5" | "forever";
const TERMS: TermKey[] = ["1", "5", "forever"];
const termOf = (key: TermKey): ZnsTerm => (key === "forever" ? "forever" : { years: Number(key) });

/** Checks a Zcash Name, prices it, and hands its purchase to Pay URI. */
const MyName: React.FC = () => {
  const { t } = useI18n();
  const { currentWallet, addressesUnified, valueTransfers, zecPrice, info } = useContext(ContextApp);
  const chain = currentWallet?.chain_name ?? "";
  const currency = info.currencyName || "ZEC";

  const [typed, setTyped] = useState<string>("");
  const [checked, setChecked] = useState<{ name: string; result: ZnsAvailability } | null>(null);
  const [term, setTerm] = useState<TermKey>("1");
  const [typedRate, setTypedRate] = useState<string>("");
  const [buying, setBuying] = useState<boolean>(false);
  const [error, setError] = useState<string>("");

  const name = claimNameOf(typed);
  const valid = isClaimName(name);

  useEffect(() => {
    setChecked(null);
    setError("");
    if (!valid) return;
    let cancelled = false;
    let id: ReturnType<typeof setTimeout>;
    const check = async () => {
      const result = await checkZnsAvailability(name, chain).catch(() => ({ ok: false, reason: "network" }) as const);
      if (cancelled) return;
      setChecked({ name, result });
      if (!result.ok && result.reason === "network") id = setTimeout(check, RETRY_MS);
    };
    id = setTimeout(check, CHECK_MS);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [name, valid, chain]);

  // The mint takes only an address with an Orchard receiver.
  const ua = useMemo(() => {
    const orchard = addressesUnified.filter((a) => a.has_orchard);
    return (orchard.find((a) => a.address_index === 0) ?? orchard[0])?.encoded_address ?? "";
  }, [addressesUnified]);

  const claims = useMemo(() => claimsIn(valueTransfers), [valueTransfers]);

  const answer = checked?.name === name ? checked.result : null;
  const price = answer?.ok && answer.available ? answer : null;
  const usd = !price ? 0 : term === "forever" ? price.foreverUsd : price.annualUsd * Number(term);
  // The wallet fetches no price on testnet, nor with the mixnet off.
  const rate = zecPrice > 0 ? zecPrice : Number(typedRate.replace(",", "."));
  const amount = usd > 0 && rate > 0 && Number.isFinite(rate) ? claimAmount(usd, rate) : "";

  const status = (): { tone: FieldTone; help: string } => {
    if (!typed.trim()) return { tone: "neutral", help: t("myname.hint") };
    if (!valid) return { tone: "invalid", help: t("myname.invalid") };
    if (!answer) return { tone: "neutral", help: t("myname.checking") };
    if (!answer.ok) return { tone: "invalid", help: t(`myname.error-${answer.reason}`) };
    return answer.available
      ? { tone: "valid", help: t("myname.free", { name }) }
      : { tone: "invalid", help: t("myname.taken", { name }) };
  };

  const buy = async () => {
    setBuying(true);
    setError("");
    try {
      const built = await buildZnsClaimUri({ name, ua, term: termOf(term), amount }, chain);
      if (built.ok) openPayURI(built.uri);
      else setError(built.reason === "taken" ? t("myname.taken", { name }) : t(`myname.error-${built.reason}`));
    } catch {
      setError(t("myname.error-network"));
    } finally {
      setBuying(false);
    }
  };

  return (
    <Screen title={t("myname.title")}>
      <Card className={styles.form}>
        <div className={styles.wide}>
          <TextField
            label={t("myname.label")}
            placeholder="alice.zcash"
            autoFocus
            spellCheck={false}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            {...status()}
          />
        </div>
        {price && (
          <>
            <Segmented<TermKey>
              label={t("myname.term")}
              value={term}
              onChange={setTerm}
              options={TERMS.map((key) => ({ value: key, label: t(`myname.term-${key}`) }))}
            />
            {!(zecPrice > 0) && (
              <TextField
                label={t("myname.rate")}
                help={t("myname.rate-help")}
                inputMode="decimal"
                value={typedRate}
                onChange={(e) => setTypedRate(e.target.value)}
              />
            )}
            <div className={styles.wide}>
              <DetailList>
                <DetailRow label={t("myname.price")} value={`$${usd}`} />
                <DetailRow
                  label={t("myname.to-pay", { percent: PRICE_MARGIN * 100 })}
                  value={amount ? `${amount} ${currency}` : "--"}
                />
                <DetailRow label={t("myname.points-to")} value={ua || "--"} mono stack />
              </DetailList>
            </div>
            <p className={styles.note}>{t("myname.public")}</p>
            {error && <AlertBanner tone="danger">{error}</AlertBanner>}
            <Button variant="primary" busy={buying} disabled={!amount || !ua} onClick={buy}>
              {t("myname.buy", { name })}
            </Button>
          </>
        )}
      </Card>
      {claims.length > 0 && (
        <Card className={styles.form}>
          <h2 className={styles.heading}>{t("myname.claims")}</h2>
          {claims.map((claim) => (
            <ClaimRow key={`${chain}-${claim.name}`} claim={claim} chain={chain} />
          ))}
        </Card>
      )}
    </Screen>
  );
};

export default MyName;
