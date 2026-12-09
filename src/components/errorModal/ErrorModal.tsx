import { useContext } from "react";
import { ContextApp } from "../../context/ContextAppState";
import { useI18n } from "../../i18n/i18n";
import { Modal } from "../ui/Modal";
import Button from "../ui/Button";
import styles from "../confirmModal/ConfirmModal.module.css";

type ErrorModalProps = {
  closeModal: () => void;
};

const ErrorModal: React.FC<ErrorModalProps> = ({ closeModal }) => {
  const { t } = useI18n();
  const context = useContext(ContextApp);
  const { errorModal } = context;
  const { title, body, modalIsOpen } = errorModal;

  return (
    <Modal
      isOpen={modalIsOpen}
      onClose={closeModal}
      title={title}
      footer={
        <Button variant="quiet" onClick={closeModal}>
          {t("close")}
        </Button>
      }
    >
      {typeof body === "string" ? <p className={styles.message}>{body}</p> : body}
    </Modal>
  );
};

export default ErrorModal;
