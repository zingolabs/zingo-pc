import { useContext, useState } from "react";
import { ContextApp } from "../../../context/ContextAppState";
import RPC from "../../../rpc/rpc";
import { Modal } from "../../ui/Modal";
import Button from "../../ui/Button";
import AlertBanner from "../../ui/AlertBanner";
import MixnetIcon, { mixnetPhase } from "../../ui/MixnetIcon";
import ServerModal from "../../serverHealthLine/ServerModal";
import { DOT_TOOLTIP } from "../../serverHealthLine/ServerHealthLine";
import { deriveServerHealth } from "../../../rpc/components/serverHealth";
import { doctorRows, journalLine } from "../../../rpc/components/mixnetDoctor";
import { useI18n } from "../../../i18n/i18n";
import { STEP_CLASS, STEP_MARK, TONE_CLASS, useMixnetDoctor } from "./MixnetDoctor";
import styles from "./Mixnet.module.css";

type MixnetModalProps = {
  modalIsOpen: boolean;
  closeModal: () => void;
};

// Mobile's Mixnet Doctor, plus the per-session off switch only pc has.
// Its own component so the doctor reads main only while the modal is open.
const MixnetScreen = ({ closeModal }: { closeModal: () => void }) => {
  const { mixnetView, currentWallet, info, serverHealth } = useContext(ContextApp);
  const { t } = useI18n();
  const doctor = useMixnetDoctor();
  const [busy, setBusy] = useState<boolean>(false);
  const [detailsOpen, setDetailsOpen] = useState<boolean>(false);
  const [serverOpen, setServerOpen] = useState<boolean>(false);

  const active =
    mixnetView.statusKey === "mixnet.status.ready" ||
    mixnetView.statusKey === "mixnet.status.bootstrapping" ||
    mixnetView.statusKey === "mixnet.status.retrying";
  const off = mixnetView.statusKey === "mixnet.status.off";
  // The mixnet is absent and nobody consented to clearnet, so sends refuse.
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

  const { verdict, steps } = doctor;
  const restart = () => {
    doctor.forgetDirect();
    return run(RPC.restartMixnet);
  };
  const health = deriveServerHealth(serverHealth);
  // Newest first: the line that matters after a failure is the last one written.
  const journal = doctor.run ? doctor.run.state.journal.slice().reverse() : [];

  return (
    <Modal
      isOpen
      onClose={closeModal}
      title={
        <span className={styles.title}>
          <MixnetIcon phase={mixnetPhase(mixnetView.statusKey)} size={22} />
          {t("mixnetdoctor.title")}
        </span>
      }
      footer={
        <>
          {off ? (
            <Button variant="nym" onClick={() => run(RPC.startMixnet)} disabled={busy}>
              {t("mixnetdoctor.turn-on")}
            </Button>
          ) : (
            <Button variant={stranded ? "dangerText" : "secondary"} onClick={() => run(RPC.stopMixnet)} disabled={busy}>
              {t("mixnetdoctor.turn-off")}
            </Button>
          )}
          <Button variant="primary" onClick={closeModal}>
            {t("close")}
          </Button>
        </>
      }
    >
      <div className={styles.section}>
        <p className={styles.intro}>{t("mixnetdoctor.intro")}</p>

        {verdict && (
          <div className={styles.verdict}>
            <span data-testid="mixnet-doctor-headline" className={`${styles.headline} ${TONE_CLASS[verdict.tone]}`}>
              {t(`mixnetdoctor.${verdict.headlineKey}`)}
            </span>
            <span className={styles.verdictDetail}>{t(`mixnetdoctor.${verdict.detailKey}`)}</span>
          </div>
        )}

        {steps.length > 0 && (
          <ul className={styles.steps}>
            {steps.map((step) => (
              <li key={step.labelKey} className={`${styles.step} ${STEP_CLASS[step.state]}`}>
                <span className={styles.stepMark}>{STEP_MARK[step.state]}</span>
                {t(`mixnetdoctor.${step.labelKey}`)}
                {step.state === "unchecked" && <span className={styles.muted}>{t("mixnetdoctor.not-checked")}</span>}
              </li>
            ))}
          </ul>
        )}

        {stranded && <AlertBanner tone="info">{t("mixnetdoctor.stranded")}</AlertBanner>}

        <div className={styles.doctorActions}>
          {verdict?.action === "server" && currentWallet && (
            <Button variant="primary" size="small" onClick={() => setServerOpen(true)}>
              {t("mixnetdoctor.choose-server")}
            </Button>
          )}
          {verdict?.action === "restart" && (
            <Button variant="primary" size="small" onClick={restart} disabled={busy}>
              {t("mixnetdoctor.restart")}
            </Button>
          )}
          {!off && currentWallet && (
            <Button
              variant={verdict?.action === "none" ? "primary" : "text"}
              size="small"
              onClick={doctor.runDiagnostics}
              disabled={doctor.running}
            >
              {t(doctor.running ? "mixnetdoctor.running" : "mixnetdoctor.run")}
            </Button>
          )}
          {doctor.run && (
            <Button variant="text" size="small" onClick={doctor.copyReport}>
              {t("mixnetdoctor.copy-report")}
            </Button>
          )}
          {doctor.run && (
            <Button
              variant="text"
              size="small"
              aria-expanded={detailsOpen}
              onClick={() => setDetailsOpen(!detailsOpen)}
            >
              {t(detailsOpen ? "mixnetdoctor.details-hide" : "mixnetdoctor.details")}
            </Button>
          )}
        </div>

        {detailsOpen && doctor.run && (
          <div className={styles.details}>
            <dl data-testid="mixnet-doctor-rows" className={styles.rows}>
              {doctorRows(doctor.run).map((row) => (
                <div key={row.label} className={styles.row}>
                  <dt className={styles.muted}>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
            <div data-testid="mixnet-doctor-journal" className={styles.journal}>
              {journal.length === 0 && <div className={styles.muted}>{t("mixnetdoctor.journal-empty")}</div>}
              {journal.map((entry, index) => (
                <div
                  key={`${entry.at}-${journal.length - index}`}
                  className={entry.level === "error" ? styles.bad : entry.level === "warn" ? styles.warn : undefined}
                >
                  {journalLine(entry)}
                </div>
              ))}
            </div>
            <p className={styles.fine}>{t("mixnetdoctor.privacy")}</p>
          </div>
        )}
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
    </Modal>
  );
};

const MixnetModal = ({ modalIsOpen, closeModal }: MixnetModalProps) =>
  modalIsOpen ? <MixnetScreen closeModal={closeModal} /> : null;

export default MixnetModal;
