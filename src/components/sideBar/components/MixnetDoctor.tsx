import { useCallback, useContext, useEffect, useRef, useState } from "react";
import styles from "./Mixnet.module.css";
import RPC from "../../../rpc/rpc";
import { native } from "../../../electronBridge";
import { ContextApp } from "../../../context/ContextAppState";
import { useCopy } from "../../common/useCopy";
import { useI18n } from "../../../i18n/i18n";
import {
  DoctorDirect,
  DoctorRun,
  DoctorState,
  DoctorStep,
  DoctorStepState,
  DoctorTone,
  DoctorVerdict,
  NOT_RUN,
  diagnose,
  doctorReport,
  doctorSteps,
  indicator,
} from "../../../rpc/components/mixnetDoctor";

// Fast enough that a start or a reconnect reads as it happens. It only reads
// what main has already recorded.
const REFRESH_MS = 2000;

export const TONE_CLASS: Record<DoctorTone, string> = {
  ok: styles.ok,
  warn: styles.warn,
  bad: styles.bad,
  neutral: "",
};

export const STEP_MARK: Record<DoctorStepState, string> = {
  ok: "✓",
  fail: "✗",
  running: "…",
  unchecked: "–",
};

export const STEP_CLASS: Record<DoctorStepState, string> = {
  ok: styles.ok,
  fail: styles.bad,
  running: styles.muted,
  unchecked: styles.muted,
};

export type MixnetDoctorHandle = {
  run: DoctorRun | null;
  running: boolean;
  verdict: DoctorVerdict | null;
  steps: DoctorStep[];
  runDiagnostics: () => Promise<void>;
  forgetDirect: () => void;
  copyReport: () => void;
};

/** Reads what main has recorded about the mixnet while the Mixnet screen is open. */
export function useMixnetDoctor(): MixnetDoctorHandle {
  const { currentWallet, info } = useContext(ContextApp);
  const serverUri: string = currentWallet?.uri || info.serverUri || "";
  const chainName: string = currentWallet?.chain_name ?? "";
  const [state, setState] = useState<DoctorState | null>(null);
  const [direct, setDirect] = useState<DoctorDirect>(NOT_RUN);
  const [directIndicator, setDirectIndicator] = useState<string>("");
  const [running, setRunning] = useState<boolean>(false);
  const { t } = useI18n();
  const { copy } = useCopy(1500);
  const mounted = useRef<boolean>(true);

  const refresh = useCallback(async () => {
    try {
      const next = await RPC.getMixnetDoctorState();
      if (mounted.current && next) setState(next);
      return next;
    } catch {
      // The last reading stays up. A failed read is not news about the mixnet.
      return null;
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    refresh();
    const tick = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(tick);
  }, [refresh]);

  // The direct probe leaves from the real IP, so it waits for the button.
  const runDiagnostics = async () => {
    setRunning(true);
    const read = await refresh();
    const start = Date.now();
    let probed: DoctorDirect;
    try {
      const lightd = JSON.parse(await native.get_lightd_info_server(serverUri));
      probed = {
        kind: "answered",
        chainName: String(lightd.chain_name ?? ""),
        blockHeight: Number(lightd.block_height ?? 0),
        latencyMs: Date.now() - start,
      };
    } catch (e) {
      probed = { kind: "failed", cause: e instanceof Error ? e.message : String(e) };
    }
    if (!mounted.current) return;
    setDirect(probed);
    setDirectIndicator(read ? indicator(read) : state ? indicator(state) : "");
    setRunning(false);
  };

  const forgetDirect = () => setDirect(NOT_RUN);

  // A direct answer speaks for the state it was taken against. Once the mixnet
  // has moved on, the verdict says what is true now and the probe stays only
  // for the details and the report.
  const current = state && directIndicator === indicator(state) ? direct : NOT_RUN;
  const run: DoctorRun | null = state ? { serverUri, chainName, state, direct } : null;
  const verdict = state ? diagnose(state, current) : null;
  const steps = state && (running || current.kind !== "not-run") ? doctorSteps(state, current, running) : [];

  const copyReport = () => {
    if (!run) return;
    copy(doctorReport(run), t("mixnetdoctor.report-copied"));
  };

  return { run, running, verdict, steps, runDiagnostics, forgetDirect, copyReport };
}
