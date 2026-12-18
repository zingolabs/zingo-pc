import { useCallback, useEffect, useRef, useState } from "react";
import { Modal } from "../../ui/Modal";
import Button from "../../ui/Button";
import styles from "./Mixnet.module.css";
import RPC from "../../../rpc/rpc";
import { useCopy } from "../../common/useCopy";
import {
  DoctorState,
  DoctorTone,
  DoctorVerdict,
  diagnose,
  doctorReport,
  lastCause,
  nymLine,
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

const clock = (at: number) => new Date(at).toLocaleTimeString();

export type MixnetDoctorHandle = {
  state: DoctorState | null;
  copied: boolean;
  verdict: DoctorVerdict | null;
  copyReport: () => void;
};

/** Reads what main has recorded about the mixnet while the Mixnet screen is open. */
export function useMixnetDoctor(): MixnetDoctorHandle {
  const [state, setState] = useState<DoctorState | null>(null);
  const { copied, copy } = useCopy(1500);
  const mounted = useRef<boolean>(true);

  const refresh = useCallback(async () => {
    try {
      const next = await RPC.getMixnetDoctorState();
      if (mounted.current && next) setState(next);
    } catch {
      // The last reading stays up. A failed read is not news about the mixnet.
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

  const copyReport = () => {
    if (!state) return;
    copy(doctorReport(state), "Report copied to clipboard");
  };

  return { state, copied, verdict: state ? diagnose(state) : null, copyReport };
}

export const DoctorTechnicalDetails = ({
  doctor,
  closeModal,
}: {
  doctor: MixnetDoctorHandle;
  closeModal: () => void;
}) => {
  const { state } = doctor;
  if (!state) return null;

  const cause = lastCause(state);
  const indexer = state.network?.indexer;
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
            Copy report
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
          USD price is fetched over the mixnet only and never over clearnet, so USD values stay blank while this is off.
        </p>

        <div className={styles.muted}>
          <div>
            Status {state.status.mode}
            {state.status.retrying ? " (retrying)" : ""}, Nym {nymLine(state.network?.nym)}
          </div>
          <div>Indexer {indexer ? `${indexer.label} (${indexer.severity})` : "none"}</div>
          {cause && <div>Last cause: {cause}</div>}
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

        <p className={styles.fine}>The report holds states, times and errors, never keys, addresses or balances.</p>
      </div>
    </Modal>
  );
};
