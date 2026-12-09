import { useContext } from "react";
import { ContextApp } from "../../context/ContextAppState";
import { useI18n } from "../../i18n/i18n";
import { Modal } from "../ui/Modal";
import Button from "../ui/Button";
import styles from "./ConfirmModal.module.css";

type ConfirmModalProps = {
  closeModal: () => void;
};

const ConfirmModal: React.FC<ConfirmModalProps> = ({ closeModal }) => {
  const { t } = useI18n();
  const context = useContext(ContextApp);
  const { confirmModal } = context;
  const { title, body, modalIsOpen, runAction, alternate, action } = confirmModal;

  return (
    <Modal
      isOpen={modalIsOpen}
      onClose={closeModal}
      title={title}
      footer={
        <>
          <Button variant="quiet" onClick={closeModal}>
            {t("cancel")}
          </Button>
          {/* It leads somewhere else rather than answering the question, so it
              sits between the two answers, not in the main action's place. */}
          {alternate && (
            <Button
              variant="secondary"
              onClick={() => {
                alternate.action();
                closeModal();
              }}
            >
              {alternate.label}
            </Button>
          )}
          <Button
            variant={action?.danger ? "danger" : "primary"}
            onClick={() => {
              runAction();
              closeModal();
            }}
          >
            {action?.label ?? t("confirm")}
          </Button>
        </>
      }
    >
      {typeof body === "string" ? <p className={styles.message}>{body}</p> : body}
    </Modal>
  );
};

export default ConfirmModal;
