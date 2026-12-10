import { useContext, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ContextApp } from "../../../context/ContextAppState";
import RPC from "../../../rpc/rpc";
import routes from "../../../constants/routes.json";
import { Modal } from "../../ui/Modal";
import Button from "../../ui/Button";
import AlertBanner from "../../ui/AlertBanner";
import { StatusPill, type Tone } from "../../ui/Badge";
import { DetailList, DetailRow } from "../../ui/DetailList";
import { DoctorSteps, DoctorTechnicalDetails, TONE_CLASS, useMixnetDoctor } from "./MixnetDoctor";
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
  "mixnet.status.died": "Connection to the mixnet was lost",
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
  const { mixnetView } = useContext(ContextApp);
  const navigate = useNavigate();
  const doctor = useMixnetDoctor();
  const [busy, setBusy] = useState<boolean>(false);
  const [detailsOpen, setDetailsOpen] = useState<boolean>(false);

  const ready = mixnetView.statusKey === "mixnet.status.ready";
  // Active while the transport is up or coming up; anything else (off,
  // unattached, died) offers to start it again.
  const active =
    ready ||
    mixnetView.statusKey === "mixnet.status.bootstrapping" ||
    mixnetView.statusKey === "mixnet.status.retrying";
  const off = mixnetView.statusKey === "mixnet.status.off";
  // The transport is absent and nobody consented to clearnet, so sends refuse.
  // A build with no proxy binary can never start one, so the opt-out must stay
  // on offer: switching off needs no proxy, it only records the consent.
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
  const chooseServer = () => {
    closeModal();
    navigate(routes.ADDNEWWALLET, { state: { mode: "settings" } });
  };
  // A stranded transport already offers Restart, which is this same restart.
  const offerRestart = verdict?.action === "restart" && !stranded;
  const offerServer = verdict?.action === "server";
  const offerReport = verdict?.tone === "bad" || verdict?.tone === "warn";
  const pill = PILL[mixnetView.statusKey];

  const broadcasts = ready
    ? "Routed via the Nym mixnet"
    : off
      ? "Direct to server (this session)"
      : "Paused until the mixnet is ready";
  const price = ready ? "Fetched through the mixnet" : off ? "Not fetched while off" : "Waiting for the mixnet";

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
          <Button variant="quiet" onClick={doctor.runDiagnostics} disabled={doctor.running}>
            {doctor.steps ? "Run again" : "Run diagnostics"}
          </Button>
          {offerReport && (
            <Button variant="quiet" onClick={doctor.copyReport}>
              {doctor.copied ? "Copied" : "Copy report"}
            </Button>
          )}
          {offerServer && (
            <Button variant="secondary" onClick={chooseServer}>
              Choose server
            </Button>
          )}
          {(stranded || offerRestart) && (
            <Button
              variant="secondary"
              onClick={() => run(stranded ? RPC.startMixnet : RPC.restartMixnet)}
              disabled={busy}
            >
              Restart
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
        The mixnet hides your IP address by routing your payments and the ZEC price through several mix nodes. Syncing
        goes straight to the server. It starts on in every session; turning it off lasts only until you reopen the app.
      </p>
      <div className={styles.section}>
        <DetailList>
          <DetailRow
            label="Tunnel status"
            value={
              doctor.running ? (
                <span className={styles.muted}>Checking…</span>
              ) : (
                <span className={verdict ? TONE_CLASS[verdict.tone] : undefined}>
                  {verdict?.headline ?? STATUS_TEXT[mixnetView.statusKey] ?? "Unknown"}
                  {verdict?.detail && <span className={styles.verdictDetail}>{verdict.detail}</span>}
                </span>
              )
            }
          />
          <DetailRow label="Transaction broadcasts" value={broadcasts} />
          <DetailRow label="ZEC fiat price" value={price} />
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

        {doctor.running && <AlertBanner tone="info">This can take up to a minute.</AlertBanner>}
        {doctor.steps && <DoctorSteps steps={doctor.steps} />}

        <p className={styles.fine}>Diagnostics check each step, contacting Nym and your server from your IP.</p>
        <Button variant="text" size="small" className={styles.detailsLink} onClick={() => setDetailsOpen(true)}>
          Technical details
        </Button>
      </div>

      {detailsOpen && doctor.state && (
        <DoctorTechnicalDetails doctor={doctor} closeModal={() => setDetailsOpen(false)} />
      )}
    </Modal>
  );
};

const MixnetModal = ({ modalIsOpen, closeModal }: MixnetModalProps) =>
  modalIsOpen ? <MixnetScreen closeModal={closeModal} /> : null;

export default MixnetModal;
