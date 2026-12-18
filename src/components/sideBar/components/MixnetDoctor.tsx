import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { Modal } from "../../ui/Modal";
import Button from "../../ui/Button";
import styles from "./Mixnet.module.css";
import RPC from "../../../rpc/rpc";
import { native } from "../../../electronBridge";
import { ContextApp } from "../../../context/ContextAppState";
import { useCopy } from "../../common/useCopy";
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
  doctorRows,
  doctorSteps,
  indicator,
  journalLine,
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
    copy(doctorReport(run), "Report copied to clipboard");
  };

  return { run, running, verdict, steps, runDiagnostics, forgetDirect, copyReport };
}

export const DoctorTechnicalDetails = ({
  doctor,
  closeModal,
}: {
  doctor: MixnetDoctorHandle;
  closeModal: () => void;
}) => {
  const { run } = doctor;
  if (!run) return null;

  // Newest first: the line that matters when something just went wrong is the last
  // one written, and it should not take a scroll to reach.
  const journal = run.state.journal.slice().reverse();

  return (
    <Modal
      isOpen
      onClose={closeModal}
      title="Technical details"
      size="large"
      footer={
        <>
          <Button variant="quiet" onClick={doctor.copyReport}>
            Copy report
          </Button>
          <Button variant="primary" onClick={closeModal}>
            Close
          </Button>
        </>
      }
    >
      <div className={styles.details}>
        <dl data-testid="mixnet-doctor-rows" className={styles.rows}>
          {doctorRows(run).map((row) => (
            <div key={row.label} className={styles.row}>
              <dt className={styles.muted}>{row.label}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
        </dl>

        <div data-testid="mixnet-doctor-journal" className={styles.journal}>
          {journal.length === 0 && <div className={styles.muted}>Nothing has happened yet.</div>}
          {journal.map((entry, index) => (
            <div
              key={`${entry.at}-${journal.length - index}`}
              className={entry.level === "error" ? styles.bad : entry.level === "warn" ? styles.warn : undefined}
            >
              {journalLine(entry)}
            </div>
          ))}
        </div>

        <p className={styles.fine}>The report holds servers, times and errors, never keys, addresses or balances.</p>
      </div>
    </Modal>
  );
};
