import React, { useContext, useState } from "react";
import { ArrowLeftRightIcon, GlobeIcon } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { ContextApp } from "../../context/ContextAppState";
import { BlockExplorerEnum } from "../appstate";
import { useI18n } from "../../i18n/i18n";
import Button from "../ui/Button";
import Select from "../ui/Select";
import TextField from "../ui/TextField";
import { RowIcon, SectionHead } from "./parts";
import styles from "./Settings.module.css";

const normalizeCustom = (selected: BlockExplorerEnum, value: string) => {
  if (selected !== BlockExplorerEnum.Custom) return "";
  return value.endsWith("/") || value.endsWith("=") ? value : `${value}/`;
};

type Draft = {
  mainTx: BlockExplorerEnum;
  mainTxCustom: string;
  mainAddr: BlockExplorerEnum;
  mainAddrCustom: string;
  testTx: BlockExplorerEnum;
  testTxCustom: string;
  testAddr: BlockExplorerEnum;
  testAddrCustom: string;
};

type Kind = "mainTx" | "mainAddr" | "testTx" | "testAddr";

type ExplorerRowProps = {
  icon: LucideIcon;
  label: string;
  hint: string;
  placeholder: string;
  value: BlockExplorerEnum;
  onChange: (v: BlockExplorerEnum) => void;
  customValue: string;
  onCustomChange: (v: string) => void;
  /** Offers ZecBlock's private explorer, which looks up Mainnet transactions only. */
  privateExplorer: boolean;
};

export const ExplorerRow = ({
  icon,
  label,
  hint,
  placeholder,
  value,
  onChange,
  customValue,
  onCustomChange,
  privateExplorer,
}: ExplorerRowProps) => {
  const { t } = useI18n();
  const options = [
    { value: "", label: t("settings.select"), disabled: true },
    { value: BlockExplorerEnum.Zcashexplorer, label: "Zcash Explorer App" },
    { value: BlockExplorerEnum.ZecBlock, label: "ZecBlock" },
    { value: BlockExplorerEnum.Zexplorer, label: "Zexplorer" },
    ...(privateExplorer ? [{ value: BlockExplorerEnum.ZecBlockPrivate, label: "ZecBlock Private" }] : []),
    { value: BlockExplorerEnum.ShieldedScan, label: "ShieldedScan" },
    { value: BlockExplorerEnum.Custom, label: t("settings.custom") },
  ];
  return (
    <div className={`${styles.row} ${styles.rowStack}`}>
      <div className={styles.rowLine}>
        <RowIcon icon={icon} />
        <div className={styles.rowMain}>
          <div className={styles.rowTitle}>{label}</div>
          <div className={styles.rowSub}>{hint}</div>
        </div>
        <div className={styles.explorerSelect}>
          <Select
            aria-label={label}
            options={options}
            value={value}
            onChange={(v) => onChange(v as BlockExplorerEnum)}
          />
        </div>
      </div>
      {value === BlockExplorerEnum.Custom && (
        <TextField
          aria-label={`${label} ${t("settings.custom-url")}`}
          mono
          placeholder={placeholder}
          value={customValue}
          onChange={(e) => onCustomChange(e.target.value)}
        />
      )}
    </div>
  );
};

/** Which explorer opens a transaction or an address, per network; Custom takes a URL prefix. Saved with Save. */
const ExplorersTab = () => {
  const { t } = useI18n();
  const ctx = useContext(ContextApp);
  const saved: Draft = {
    mainTx: ctx.blockExplorerMainnetTransaction,
    mainTxCustom: ctx.blockExplorerMainnetTransactionCustom,
    mainAddr: ctx.blockExplorerMainnetAddress,
    mainAddrCustom: ctx.blockExplorerMainnetAddressCustom,
    testTx: ctx.blockExplorerTestnetTransaction,
    testTxCustom: ctx.blockExplorerTestnetTransactionCustom,
    testAddr: ctx.blockExplorerTestnetAddress,
    testAddrCustom: ctx.blockExplorerTestnetAddressCustom,
  };
  const [draft, setDraft] = useState<Draft | null>(null);
  const shown: Draft = draft ?? saved;
  const dirty = !!draft && (Object.keys(saved) as (keyof Draft)[]).some((k) => draft[k] !== saved[k]);

  const update = (patch: Partial<Draft>) => setDraft({ ...shown, ...patch });

  const incomplete = (["mainTx", "mainAddr", "testTx", "testAddr"] as Kind[]).some(
    (k) => shown[k] === BlockExplorerEnum.Custom && !shown[`${k}Custom`],
  );

  const save = () => {
    ctx.setBlockExplorer({
      blockExplorerMainnetAddress: shown.mainAddr,
      blockExplorerMainnetAddressCustom: normalizeCustom(shown.mainAddr, shown.mainAddrCustom),
      blockExplorerMainnetTransaction: shown.mainTx,
      blockExplorerMainnetTransactionCustom: normalizeCustom(shown.mainTx, shown.mainTxCustom),
      blockExplorerTestnetAddress: shown.testAddr,
      blockExplorerTestnetAddressCustom: normalizeCustom(shown.testAddr, shown.testAddrCustom),
      blockExplorerTestnetTransaction: shown.testTx,
      blockExplorerTestnetTransactionCustom: normalizeCustom(shown.testTx, shown.testTxCustom),
    });
    setDraft(null);
  };

  const row = (kind: Kind, label: string, placeholder: string) => (
    <ExplorerRow
      icon={kind === "mainTx" || kind === "testTx" ? ArrowLeftRightIcon : GlobeIcon}
      label={label}
      hint={t("settings.explorer-hint")}
      placeholder={placeholder}
      value={shown[kind]}
      onChange={(v) => update({ [kind]: v })}
      customValue={shown[`${kind}Custom`]}
      onCustomChange={(v) => update({ [`${kind}Custom`]: v })}
      privateExplorer={kind === "mainTx"}
    />
  );

  return (
    <>
      <SectionHead title={t("settings.tabs.explorers")} subtitle={t("settings.explorers-sub")} />
      {row("mainTx", t("settings.mainnet-tx"), "https://mainnet.block-explorer/tx/")}
      {row("mainAddr", t("settings.mainnet-addr"), "https://mainnet.block-explorer/address/")}
      {row("testTx", t("settings.testnet-tx"), "https://testnet.block-explorer/tx/")}
      {row("testAddr", t("settings.testnet-addr"), "https://testnet.block-explorer/address/")}
      <div className={styles.foot}>
        <Button variant="quiet" disabled={!dirty} onClick={() => setDraft(null)}>
          {t("cancel")}
        </Button>
        <Button variant="primary" disabled={!dirty || incomplete} onClick={save}>
          {t("save")}
        </Button>
      </div>
    </>
  );
};

export default ExplorersTab;
