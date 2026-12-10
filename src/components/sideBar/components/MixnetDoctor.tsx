import { useCallback, useEffect, useRef, useState } from "react";
import { CheckIcon, XIcon } from "lucide-react";
import { Modal } from "../../ui/Modal";
import Button from "../../ui/Button";
import Icon from "../../ui/Icon";
import AlertBanner from "../../ui/AlertBanner";
import { DetailList, DetailRow } from "../../ui/DetailList";
import styles from "./Mixnet.module.css";
import RPC from "../../../rpc/rpc";
import { useCopy } from "../../common/useCopy";
import {
  DoctorRowState,
  DoctorRun,
  DoctorState,
  DoctorStep,
  DoctorStepState,
  DoctorTone,
  DoctorVerdict,
  diagnose,
  doctorReport,
  doctorRows,
  doctorSteps,
  historyLines,
  lastCause,
} from "../../../rpc/components/mixnetDoctor";

// Fast enough that a bootstrap reads as it happens. It only reads what main has
// already recorded, so it costs no network. Faster during a run, for the steps.
const REFRESH_MS = 2000;
const REFRESH_RUNNING_MS = 500;

export const TONE_CLASS: Record<DoctorTone, string> = {
  ok: styles.ok,
  warn: styles.warn,
  bad: styles.bad,
  neutral: "",
};

const STEP_CLASS: Record<DoctorStepState, string> = {
  ok: styles.ok,
  fail: styles.bad,
  running: styles.muted,
  unchecked: styles.muted,
};
const STEP_WORD: Record<DoctorStepState, string> = { ok: "OK", fail: "Failed", running: "…", unchecked: "not checked" };

const ROW_CLASS: Record<DoctorRowState, string> = { ok: styles.ok, fail: styles.bad, skip: styles.muted };

const Mark = ({ state }: { state: "ok" | "fail" | "other" }) => (
  <span className={styles.stepMark}>
    {state === "ok" ? <Icon icon={CheckIcon} size="sm" /> : state === "fail" ? <Icon icon={XIcon} size="sm" /> : "–"}
  </span>
);

const clock = (at: number) => new Date(at).toLocaleTimeString();

export type MixnetDoctorHandle = {
  state: DoctorState | null;
  run: DoctorRun | null;
  running: boolean;
  // The run measured a connection that is no longer the one in use.
  stale: boolean;
  copied: boolean;
  verdict: DoctorVerdict | null;
  steps: DoctorStep[] | null;
  runDiagnostics: () => Promise<void>;
  copyReport: () => void;
};

/**
 * The evaluation of the Nym transport, for the Mixnet screen.
 *
 * What main has recorded is read while the screen is open, because it is what is
 * left of a failure once it has passed. The measuring waits for the button, because
 * one leg goes from the real IP and zingolib keeps that a thing the user asks for,
 * never something a screen does by being opened.
 */
export function useMixnetDoctor(): MixnetDoctorHandle {
  const [state, setState] = useState<DoctorState | null>(null);
  const [run, setRun] = useState<DoctorRun | null>(null);
  // The transport's status when the run finished, which is what its answers are about.
  const [runMode, setRunMode] = useState<string | null>(null);
  const [running, setRunning] = useState<boolean>(false);
  const { copied, copy } = useCopy(1500);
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
    const tick = setInterval(refresh, running ? REFRESH_RUNNING_MS : REFRESH_MS);
    return () => clearInterval(tick);
  }, [refresh, running]);

  const runDiagnostics = async () => {
    setRunning(true);
    setRun(null);
    try {
      const finished = await RPC.runMixnetDoctor();
      if (mounted.current) setRun(finished);
      const after = await refresh();
      if (mounted.current) setRunMode(after?.status.mode ?? null);
    } finally {
      if (mounted.current) setRunning(false);
    }
  };

  // A run answers for the transport it measured. Once the status has moved on or the
  // proxy has been replaced, the screen says what is true now, and the run stays only
  // for the details and report, marked as past.
  const current = run && state?.status.mode === runMode && state.proxy.socks5Addr === run.socks5Addr ? run : null;
  const stale = !!run && !current;

  const copyReport = () => {
    if (!state) return;
    copy(doctorReport(state, run, stale));
  };

  const legs = current ?? (running ? (state?.doctorProgress ?? {}) : null);
  return {
    state,
    run,
    running,
    stale,
    copied,
    verdict: state ? diagnose(state, current) : null,
    steps: state && legs ? doctorSteps(state, legs) : null,
    runDiagnostics,
    copyReport,
  };
}

// Four answers and nothing else: the sentence above says what they add up to, and
// the figures behind them are in the technical details.
/** Each leg of the run: what it checked, and how it went. */
export const DoctorSteps = ({ steps }: { steps: DoctorStep[] }) => (
  <DetailList>
    {steps.map((step) => (
      <DetailRow
        key={step.label}
        label={
          <span className={`${styles.step} ${STEP_CLASS[step.state]}`}>
            <Mark state={step.state === "ok" ? "ok" : step.state === "fail" ? "fail" : "other"} />
            <span className={step.state === "unchecked" ? styles.muted : undefined}>{step.label}</span>
          </span>
        }
        value={
          <span className={`${styles.stepValue} ${STEP_CLASS[step.state]}`}>{step.note ?? STEP_WORD[step.state]}</span>
        }
      />
    ))}
  </DetailList>
);

export const DoctorTechnicalDetails = ({
  doctor,
  closeModal,
}: {
  doctor: MixnetDoctorHandle;
  closeModal: () => void;
}) => {
  const { state, run, stale } = doctor;
  if (!state) return null;

  const history = historyLines(state.session?.attempts ?? []);
  const cause = lastCause(state);
  // Newest first: the line that matters when something just went wrong is the last
  // one written, and it should not take a scroll to reach.
  const journal = state.journal.slice().reverse();

  return (
    <Modal
      isOpen
      onClose={closeModal}
      title="Technical details"
      size="large"
      footer={
        <>
          <Button variant="quiet" onClick={doctor.copyReport}>
            {doctor.copied ? "Copied" : "Copy report"}
          </Button>
          <Button variant="primary" onClick={closeModal}>
            Close
          </Button>
        </>
      }
    >
      <div className={styles.details}>
        <p className={styles.fine}>
          The mixnet hides your IP from the indexer when you send. Disabling it routes this session over clearnet:
          faster, but the indexer sees your IP. The choice is never saved; the mixnet re-enables on the next launch. The
          ZEC price is fetched over the mixnet only and never over clearnet, so USD values stay blank while this is off.
        </p>

        {run && (
          <>
            {stale && (
              <AlertBanner tone="warning">
                Measured at {clock(run.startedAt)}, on a connection that has since changed. Run diagnostics again to
                measure this one.
              </AlertBanner>
            )}
            <DetailList>
              {doctorRows(run).map((row) => (
                <DetailRow
                  key={row.label}
                  label={
                    <span className={`${styles.step} ${ROW_CLASS[stale ? "skip" : row.state]}`}>
                      <Mark state={stale || row.state === "skip" ? "other" : row.state} />
                      {row.label}
                    </span>
                  }
                  value={<span className={styles.stepValue}>{row.value}</span>}
                />
              ))}
            </DetailList>
          </>
        )}

        <div className={styles.muted}>
          <div>
            Server {state.session?.indexer ?? "none"}, status {state.status.mode}
            {state.proxy.socks5Addr ? `, tunnel ${state.proxy.socks5Addr}` : ""}
          </div>
          <div>
            This session: {state.stats.bootstraps} connection attempts, ready {state.stats.timesReady} times,{" "}
            {state.stats.proxyExits} proxy exits, {state.stats.walletDeaths + state.stats.attachesFailed} wallet
            failures, {state.stats.restarts} restarts, {state.stats.redraws} redraws
            {state.nextRetryMs !== null && `, next retry within ${Math.round(state.nextRetryMs / 1000)}s`}
          </div>
          {cause && <div>Last cause: {cause}</div>}
          {history.map((line) => (
            <div key={line}>{line}</div>
          ))}
        </div>

        <div data-testid="mixnet-doctor-journal" className={styles.journal}>
          {journal.length === 0 && <div className={styles.muted}>Nothing has happened yet.</div>}
          {journal.map((entry, index) => (
            <div
              key={`${entry.at}-${journal.length - index}`}
              className={entry.level === "error" ? styles.bad : entry.level === "warn" ? styles.warn : undefined}
            >
              {clock(entry.at)} {entry.source}: {entry.text}
            </div>
          ))}
        </div>

        <p className={styles.fine}>
          The report holds servers, exits, times and errors, never keys, addresses or balances.
        </p>
      </div>
    </Modal>
  );
};
