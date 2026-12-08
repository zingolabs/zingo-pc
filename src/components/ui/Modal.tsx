import React, { useId } from "react";
import ReactModal from "react-modal";
import { XIcon } from "lucide-react";
import IconButton from "./IconButton";
import { useI18n } from "../../i18n/I18nProvider";
import styles from "./Overlay.module.css";

/** The modal's exit, in ms: `--duration-base`. */
const CLOSE_MS = 200;

type OverlayProps = {
  isOpen: boolean;
  onClose: () => void;
  title: React.ReactNode;
  children: React.ReactNode;
  /** The actions: quiet Cancel first, the main action last. */
  footer?: React.ReactNode;
  /** Escape and a click on the scrim close it; off while an action runs. */
  dismissible?: boolean;
};

const Overlay = ({
  side,
  isOpen,
  onClose,
  title,
  children,
  footer,
  dismissible = true,
}: OverlayProps & { side: "center" | "right" }) => {
  const { t } = useI18n();
  const titleId = useId();
  return (
    <ReactModal
      isOpen={isOpen}
      onRequestClose={onClose}
      closeTimeoutMS={CLOSE_MS}
      shouldCloseOnEsc={dismissible}
      shouldCloseOnOverlayClick={dismissible}
      aria={{ labelledby: titleId }}
      overlayClassName={{
        base: `${styles.scrim} ${side === "center" ? styles.center : styles.right}`,
        afterOpen: styles.scrimOpen,
        beforeClose: styles.scrimClosing,
      }}
      className={{
        base: side === "center" ? styles.modal : styles.drawer,
        afterOpen: styles.panelOpen,
        beforeClose: "",
      }}
    >
      <div className={styles.head}>
        <h2 id={titleId} className={styles.title}>
          {title}
        </h2>
        {dismissible && <IconButton icon={XIcon} label={t("close")} onClick={onClose} />}
      </div>
      <div className={styles.body}>{children}</div>
      {footer && <div className={styles.foot}>{footer}</div>}
    </ReactModal>
  );
};

/** A dialog in the middle of the window, over the scrim. */
export const Modal = (props: OverlayProps) => <Overlay side="center" {...props} />;

/** A panel that slides in from the right: a transaction's or a contact's details. */
export const Drawer = (props: OverlayProps) => <Overlay side="right" {...props} />;
