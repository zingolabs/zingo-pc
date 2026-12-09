import React from "react";
import { useNavigate } from "react-router-dom";
import { CircleAlertIcon, CopyIcon, PlusIcon } from "lucide-react";
import { WalletType } from "../appstate";
import { useI18n } from "../../i18n/i18n";
import routes from "../../constants/routes.json";
import APP_VERSION from "../../version";
import Utils from "../../utils/utils";
import { useCopy } from "../common/useCopy";
import AlertBanner from "../ui/AlertBanner";
import Avatar from "../ui/Avatar";
import Button from "../ui/Button";
import { DetailList, DetailRow } from "../ui/DetailList";
import Icon from "../ui/Icon";
import { StepIndicator, StepState } from "../ui/Progress";
import styles from "./LoadingScreen.module.css";

/** The steps the start screen lists, in order. */
export type StartupStep = "config" | "file" | "keys" | "server" | "sync";
export const STARTUP_STEPS: readonly StartupStep[] = ["config", "file", "keys", "server", "sync"];

/** Which listed step a step the loading screen records belongs to. */
export const startupStepOf = (raw: string): StartupStep => {
  switch (raw) {
    case "checking wallet file":
    case "opening wallet":
      return "file";
    case "reading wallet keys":
      return "keys";
    case "connecting to server":
      return "server";
    case "starting sync":
      return "sync";
    default:
      return "config";
  }
};

type StartupViewProps =
  | { kind: "loading"; wallet: WalletType | null; step: string; stalled: boolean }
  | { kind: "empty" }
  | { kind: "fatal"; step: string; detail: string };

const serverName = (uri: string): string => uri.replace(/^[a-z]+:\/\//i, "");

/**
 * The window while Zingo PC starts: the wallet being opened and its steps, a
 * notice when a step stalls, a fatal error to copy into a report, or the way
 * in when there is no wallet yet.
 */
const StartupView = (props: StartupViewProps) => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { copied, copy } = useCopy(1500);

  if (props.kind === "empty") {
    const add = (type: "new" | "seed") => navigate(routes.ADDNEWWALLET, { state: { mode: "addnew", type } });
    return (
      <div className={styles.overlay}>
        <div className={styles.card}>
          <span className={styles.brand} aria-hidden="true">
            Z
          </span>
          <h1 className={styles.title}>{t("startup.empty-title")}</h1>
          <p className={styles.text}>{t("startup.empty-text")}</p>
          <div className={styles.actions}>
            <Button variant="primary" icon={PlusIcon} onClick={() => add("new")}>
              {t("startup.create")}
            </Button>
            <Button variant="secondary" onClick={() => add("seed")}>
              {t("startup.restore")}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (props.kind === "fatal") {
    const report = `Step: ${props.step} | Error: ${props.detail} | Zingo PC ${APP_VERSION}`;
    return (
      <div className={styles.overlay}>
        <div className={`${styles.card} ${styles.cardLeft}`} role="alert">
          <div className={styles.fatalHead}>
            <span className={styles.dangerTile}>
              <Icon icon={CircleAlertIcon} size="md" />
            </span>
            <div>
              <h1 className={styles.fatalTitle}>{t("startup.fatal-title")}</h1>
              <p className={styles.muted}>{t("startup.fatal-text")}</p>
            </div>
          </div>
          <DetailList>
            <DetailRow label={t("startup.failed-step")} value={props.step} mono />
            <DetailRow label={t("startup.detail")} value={props.detail} mono stack />
            <DetailRow label={t("startup.version")} value={APP_VERSION} mono />
          </DetailList>
          <div>
            <Button variant="secondary" size="small" icon={CopyIcon} onClick={() => copy(report)}>
              {copied ? t("sendscreen.copied") : t("startup.copy-error")}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const { wallet, step, stalled } = props;
  const now = STARTUP_STEPS.indexOf(startupStepOf(step));
  const label = (s: StartupStep): string =>
    s === "server" ? t("startup.step-server", { server: serverName(wallet?.uri ?? "") }) : t(`startup.step-${s}`);
  const state = (i: number): StepState => (i < now ? "done" : i === now ? (stalled ? "stalled" : "now") : "todo");

  return (
    <div className={styles.overlay}>
      <div className={styles.card}>
        <div>
          <h1 className={styles.title}>{t("startup.title")}</h1>
          <div className={styles.version}>v{APP_VERSION}</div>
        </div>
        <div className={styles.wallet}>
          {wallet && (
            <div className={styles.walletHead}>
              <Avatar tone={2} name={wallet.alias} />
              <div>
                <div className={styles.walletName}>{wallet.alias}</div>
                <div className={styles.muted}>
                  {Utils.chainDisplayName(wallet.chain_name)} · {wallet.fileName || "zingo-wallet.dat"}
                </div>
              </div>
            </div>
          )}
          <StepIndicator steps={STARTUP_STEPS.map((s, i) => ({ label: label(s), state: state(i) }))} />
        </div>
        {stalled && (
          <AlertBanner tone="warning" title={t("startup.slow-title")} className={styles.slow}>
            {t("startup.slow-text", { step: label(STARTUP_STEPS[now]) })}
          </AlertBanner>
        )}
      </div>
    </div>
  );
};

export default StartupView;
