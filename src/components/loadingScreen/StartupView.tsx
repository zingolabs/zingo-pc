import React, { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { CircleAlertIcon, CheckIcon, CopyIcon } from "lucide-react";
import { WalletType } from "../appstate";
import { useI18n } from "../../i18n/i18n";
import routes from "../../constants/routes.json";
import APP_VERSION from "../../version";
import Utils from "../../utils/utils";
import { isOffline } from "../../utils/isOffline";
import { useCopy } from "../common/useCopy";
import AlertBanner from "../ui/AlertBanner";
import Avatar from "../ui/Avatar";
import FullScreen from "../ui/FullScreen";
import Button from "../ui/Button";
import { DetailList, DetailRow } from "../ui/DetailList";
import Icon from "../ui/Icon";
import { ProgressBar } from "../ui/Progress";
import styles from "./LoadingScreen.module.css";

/** The steps the start screen goes through, in order. */
export type StartupStep = "config" | "check" | "file" | "keys" | "server" | "sync";
export const STARTUP_STEPS: readonly StartupStep[] = ["config", "check", "file", "keys", "server", "sync"];

/** Which of those steps a step the loading screen records belongs to. */
export const startupStepOf = (raw: string): StartupStep => {
  switch (raw) {
    case "reading server list":
    case "checking server":
      return "check";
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
 * The window while Zingo PC starts: the wallet being opened and the step in progress, a
 * notice when a step stalls, a fatal error to copy into a report; with no
 * wallet yet, it hands over to Add wallet.
 */
const StartupView = (props: StartupViewProps) => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { copied, copy } = useCopy(1500);
  const empty: boolean = props.kind === "empty";

  // No wallet yet: the way in is Add wallet's first step, on the wallpaper.
  useEffect(() => {
    if (empty) navigate(routes.ADDNEWWALLET, { replace: true, state: { mode: "addnew" } });
  }, [empty, navigate]);

  if (props.kind === "empty") return null;

  if (props.kind === "fatal") {
    const report = `Step: ${props.step} | Error: ${props.detail} | Zingo PC ${APP_VERSION}`;
    return (
      <FullScreen size="wide" role="alert">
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
          <Button
            variant="secondary"
            size="small"
            icon={copied ? CheckIcon : CopyIcon}
            onClick={() => copy(report, t("txtcopied"))}
          >
            {t("startup.copy-error")}
          </Button>
        </div>
      </FullScreen>
    );
  }

  const { wallet, step, stalled } = props;
  const now = STARTUP_STEPS.indexOf(startupStepOf(step));
  const current: StartupStep = STARTUP_STEPS[now];
  // zingolib connects to the server when it opens the wallet, so the file
  // step names it as well.
  const label: string =
    current === "check" || current === "file" || current === "server"
      ? t(`startup.step-${current}`, {
          server: isOffline(wallet) ? t("server.offline") : serverName(wallet?.uri ?? ""),
        })
      : t(`startup.step-${current}`);

  return (
    <FullScreen size="splash">
      <div className={styles.mark} aria-hidden="true">
        <span className={styles.ring} />
        <span className={styles.markTile}>
          <svg viewBox="0 0 24 24" fill="none" className={styles.sprout}>
            <path d="M12 20V11" className={styles.stem} />
            <path d="M12 13C7.5 13 5 10 5 6C9.5 6 12 8.5 12 13Z" className={styles.leaf} />
            <path d="M12 11C12 6.5 15 4 19 4C19 8.5 16.5 11 12 11Z" className={styles.leafLight} />
          </svg>
        </span>
      </div>
      <h1 className={styles.title}>Zingo PC</h1>
      {wallet && (
        <div className={styles.wallet}>
          <Avatar tone={1} size="small" name={wallet.alias} />
          <span className={styles.walletName}>{wallet.alias}</span>
          <span className={styles.muted}>· {Utils.chainDisplayName(wallet.chain_name)}</span>
        </div>
      )}
      <div className={styles.progress}>
        <ProgressBar value={(now + 1) / STARTUP_STEPS.length} label={label} tone={stalled ? "warning" : "accent"} />
      </div>
      <div className={`${styles.step} ${stalled ? styles.stepStalled : ""}`} role="status">
        {label}…
      </div>
      {stalled && (
        <AlertBanner tone="warning" title={t("startup.slow-title")} className={styles.slow}>
          {t("startup.slow-text", { step: label })}
        </AlertBanner>
      )}
      <div className={styles.version}>v{APP_VERSION}</div>
    </FullScreen>
  );
};

export default StartupView;
