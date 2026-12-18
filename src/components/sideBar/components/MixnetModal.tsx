import { useContext, useState } from "react";
import { ContextApp } from "../../../context/ContextAppState";
import RPC from "../../../rpc/rpc";
import { Modal } from "../../ui/Modal";
import Button from "../../ui/Button";
import AlertBanner from "../../ui/AlertBanner";
import { StatusPill, type Tone } from "../../ui/Badge";
import { DetailList, DetailRow } from "../../ui/DetailList";
import ServerModal from "../../serverHealthLine/ServerModal";
import { DOT_TOOLTIP } from "../../serverHealthLine/ServerHealthLine";
import { deriveServerHealth } from "../../../rpc/components/serverHealth";
import { DoctorTechnicalDetails, STEP_CLASS, STEP_MARK, TONE_CLASS, useMixnetDoctor } from "./MixnetDoctor";
import styles from "./Mixnet.module.css";

type MixnetModalProps = {
  modalIsOpen: boolean;
  closeModal: () => void;
};

const STATUS_TEXT: Record<string, string> = {
  "mixnet.status.ready": "Connected",
  "mixnet.status.bootstrapping": "Connecting…",
  "mixnet.status.retrying": "Can't reach the mixnet yet",
  "mixnet.status.off": "Off for this session",
  "mixnet.status.unattached": "Not connected",
  "mixnet.status.died": "The mixnet stopped",
  "mixnet.status.unknown": "Unknown",
};

/** The pill beside the title: the state in a word. */
const PILL: Record<string, { tone: Tone; label: string }> = {
  "mixnet.status.ready": { tone: "nym", label: "On" },
  "mixnet.status.bootstrapping": { tone: "warning", label: "Starting" },
  "mixnet.status.retrying": { tone: "warning", label: "Retrying" },
  "mixnet.status.off": { tone: "muted", label: "Off" },
  "mixnet.status.unattached": { tone: "danger", label: "Down" },
  "mixnet.status.died": { tone: "danger", label: "Down" },
};

// Its own component so the doctor reads main only while the modal is open.
const MixnetScreen = ({ closeModal }: { closeModal: () => void }) => {
  const { mixnetView, currentWallet, info, serverHealth } = useContext(ContextApp);
  const doctor = useMixnetDoctor();
  const [busy, setBusy] = useState<boolean>(false);
  const [detailsOpen, setDetailsOpen] = useState<boolean>(false);
  const [serverOpen, setServerOpen] = useState<boolean>(false);

  const ready = mixnetView.statusKey === "mixnet.status.ready";
  // Active while the transport is up or coming up; anything else (off,
  // unattached, died) offers to start it again.
  const active =
    ready ||
    mixnetView.statusKey === "mixnet.status.bootstrapping" ||
    mixnetView.statusKey === "mixnet.status.retrying";
  const off = mixnetView.statusKey === "mixnet.status.off";
  // The mixnet is absent and nobody consented to clearnet, so sends refuse.
  // The opt-out stays on offer.
  const stranded = !active && !off;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch {
      // The status poll republishes the outcome; a failed start stays fail-closed.
    } finally {
      setBusy(false);
    }
  };

  const verdict = doctor.verdict;
  const offerRestart = verdict?.action === "restart";
  const restart = () => {
    doctor.forgetDirect();
    return run(RPC.restartMixnet);
  };
  const health = deriveServerHealth(serverHealth);
  const pill = PILL[mixnetView.statusKey];

  const broadcasts = ready
    ? "Routed via the Nym mixnet"
    : off
      ? "Direct to server (this session)"
      : "Paused until the mixnet is ready";
  const price = ready ? "Fetched through the mixnet" : off ? "Not fetched while off" : "Waiting for the mixnet";
  const otherPrices = <span className={styles.muted}>Direct from CoinGecko and Coinbase</span>;

  return (
    <Modal
      isOpen
      onClose={closeModal}
      title={
        <span className={styles.titleRow}>
          Nym Mixnet
          {pill && <StatusPill tone={pill.tone}>● {pill.label}</StatusPill>}
        </span>
      }
      footer={
        <>
          {offerRestart && (
            <Button variant="secondary" onClick={restart} disabled={busy}>
              Restart connection
            </Button>
          )}
          {off ? (
            <Button variant="nym" onClick={() => run(RPC.startMixnet)} disabled={busy}>
              Turn on
            </Button>
          ) : (
            <Button variant={stranded ? "dangerText" : "secondary"} onClick={() => run(RPC.stopMixnet)} disabled={busy}>
              Turn off for this session
            </Button>
          )}
          <Button variant="primary" onClick={closeModal}>
            Close
          </Button>
        </>
      }
    >
      <p className={styles.intro}>
        The mixnet hides your IP address by routing your payments and the USD price through several mix nodes. Syncing
        goes straight to the server. It starts on in every session; turning it off lasts only until you reopen the app.
      </p>
      <div className={styles.section}>
        <DetailList>
          <DetailRow
            label="Mixnet status"
            value={
              <span className={verdict ? TONE_CLASS[verdict.tone] : undefined}>
                {verdict?.headline ?? STATUS_TEXT[mixnetView.statusKey] ?? "Unknown"}
                {verdict?.detail && <span className={styles.verdictDetail}>{verdict.detail}</span>}
              </span>
            }
          />
          {doctor.steps.length > 0 && (
            <DetailRow
              label="Diagnostics"
              value={
                <ul className={styles.steps}>
                  {doctor.steps.map((step) => (
                    <li key={step.label} className={`${styles.step} ${STEP_CLASS[step.state]}`}>
                      <span className={styles.stepMark}>{STEP_MARK[step.state]}</span>
                      {step.label}
                      {step.state === "unchecked" && <span className={styles.muted}>not checked</span>}
                    </li>
                  ))}
                </ul>
              }
            />
          )}
          <DetailRow label="Transaction broadcasts" value={broadcasts} />
          <DetailRow label="ZEC price (USD)" value={price} />
          <DetailRow label="ZEC price (other currencies)" value={otherPrices} />
          <DetailRow
            label="Swaps (SwapKit)"
            value={<span className={styles.muted}>Always direct, never via Nym</span>}
          />
        </DetailList>

        {stranded && (
          <AlertBanner tone="info">
            Sending is refused while the mixnet is neither ready nor deliberately off. If it cannot start on this
            machine, turn it off for this session to send directly.
          </AlertBanner>
        )}

        <p className={styles.fine}>
          Diagnostics contact your server directly from your real IP, as syncing does. They don't send test traffic
          through the mixnet.
        </p>
        <div className={styles.doctorActions}>
          {verdict?.action === "server" && currentWallet && (
            <Button variant="primary" size="small" onClick={() => setServerOpen(true)}>
              Choose server
            </Button>
          )}
          {!off && currentWallet && (
            <Button
              variant={verdict?.action === "none" ? "secondary" : "text"}
              size="small"
              onClick={doctor.runDiagnostics}
              disabled={doctor.running}
            >
              {doctor.running ? "Running…" : "Run diagnostics"}
            </Button>
          )}
          {doctor.run && (
            <Button variant="text" size="small" onClick={doctor.copyReport}>
              Copy report
            </Button>
          )}
          <Button variant="text" size="small" onClick={() => setDetailsOpen(true)}>
            Technical details
          </Button>
        </div>
      </div>

      {serverOpen && currentWallet && (
        <ServerModal
          closeModal={() => setServerOpen(false)}
          chainName={currentWallet.chain_name}
          currentUri={currentWallet.uri || info.serverUri || ""}
          mode={currentWallet.selection}
          walletName={currentWallet.alias}
          level={health}
          levelText={DOT_TOOLTIP[health]}
        />
      )}

      {detailsOpen && doctor.run && <DoctorTechnicalDetails doctor={doctor} closeModal={() => setDetailsOpen(false)} />}
    </Modal>
  );
};

const MixnetModal = ({ modalIsOpen, closeModal }: MixnetModalProps) =>
  modalIsOpen ? <MixnetScreen closeModal={closeModal} /> : null;

export default MixnetModal;
