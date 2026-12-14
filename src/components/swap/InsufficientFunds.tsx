import React from "react";

import styles from "./SwapExecute.module.css";
import { Modal } from "../ui/Modal";
import Button from "../ui/Button";
import { useI18n } from "../../i18n/i18n";

/**
 * Down to the zatoshi, dropping anything finer. `toFixed` would round up and
 * name a figure the wallet does not hold.
 */
function truncateToZatoshis(amount: number): string {
  return (Math.floor(amount * 1e8) / 1e8).toFixed(8);
}

type InsufficientFundsProps = {
  /** Shielded balance the wallet can spend, in ZEC display units. */
  spendable: number;
  /**
   * Balance minus what the live route charges on the sell side and minus the
   * reserve for the deposit's own Zcash network fee — the largest amount that
   * can actually be swapped. Falls back to the balance when no quote has
   * landed yet and neither figure is known.
   */
  maxSpendableForSwap: number;
  modalIsOpen: boolean;
  closeModal: () => void;
  onReduce: (amount: string) => void;
};

/**
 * Shown when the amount asked for is more than the wallet can spend.
 *
 * It offers the way out rather than only naming the problem: reducing to the
 * largest swappable amount is the action the user would otherwise perform by
 * hand. Offering the bare balance instead would walk them into the same
 * refusal, since the route's fees come out of that same balance.
 *
 * Truncated rather than rounded, to 8 decimals: rounding up would name a
 * figure a hair above what the wallet holds.
 */
const InsufficientFunds: React.FC<InsufficientFundsProps> = ({
  spendable,
  maxSpendableForSwap,
  modalIsOpen,
  closeModal,
  onReduce,
}) => {
  const { t } = useI18n();
  const reduced: string = truncateToZatoshis(maxSpendableForSwap);
  return (
    <Modal
      isOpen={modalIsOpen}
      onClose={closeModal}
      title={t("swap.insufficient-title")}
      footer={
        <>
          <Button variant="quiet" onClick={closeModal}>
            {t("swap.cancel")}
          </Button>
          {maxSpendableForSwap > 0 && (
            <Button
              variant="primary"
              onClick={() => {
                onReduce(reduced);
                closeModal();
              }}
            >
              {t("swap.reduce-to-amount", { amount: reduced })}
            </Button>
          )}
        </>
      }
    >
      <div className={styles.stack}>
        <div className={styles.text}>
          {t("swap.insufficient-body")} {t("swap.insufficient-hint")}
        </div>
        {maxSpendableForSwap > 0 && (
          <div className={styles.note}>
            {maxSpendableForSwap < spendable ? t("swap.reduce-note-fees") : t("swap.reduce-note-all")}
          </div>
        )}
      </div>
    </Modal>
  );
};

export default InsufficientFunds;
