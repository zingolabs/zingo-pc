import React, { useId, useLayoutEffect, useRef, useState } from "react";
import ReactModal from "react-modal";
import { XIcon } from "lucide-react";
import IconButton from "./IconButton";
import { useI18n } from "../../i18n/i18n";
import styles from "./Overlay.module.css";

/** The modal's exit, in ms: `--duration-base`. */
const CLOSE_MS = 200;

type Side = "center" | "right";

/** The overlay that went away, still open, in the commit now running; nothing once that commit is over. */
let replaced: { id: string; side: Side } | null = null;

/**
 * Where the overlay this one replaces sat, until this one is open. One detail
 * giving way to another is a new overlay, and fading it in from nothing
 * flashes the page behind.
 */
const useReplaced = (isOpen: boolean, side: Side) => {
  const id = useId();
  const [from, setFrom] = useState<Side | null>(null);
  const openRef = useRef<boolean>(isOpen);
  useLayoutEffect(() => {
    openRef.current = isOpen;
  }, [isOpen]);
  useLayoutEffect(() => {
    if (openRef.current && replaced && replaced.id !== id) setFrom(replaced.side);
    return () => {
      if (!openRef.current) return;
      replaced = { id, side };
      queueMicrotask(() => {
        replaced = null;
      });
    };
  }, [id, side]);
  return { from, opened: () => setFrom(null) };
};

type OverlayProps = {
  isOpen: boolean;
  onClose: () => void;
  /** Absent in a state that heads itself, as the send progress: then `label` names the dialog. */
  title?: React.ReactNode;
  label?: string;
  /** In the head, where a title would sit, when there is none: a detail's stepper. */
  headStart?: React.ReactNode;
  children: React.ReactNode;
  /** The actions: quiet Cancel first, the main action last. */
  footer?: React.ReactNode;
  /** Escape and a click on the scrim close it; off while an action runs. */
  dismissible?: boolean;
  /** wide: a form with side-by-side fields, as Add wallet; large: a wizard with art, as the migration. */
  size?: "regular" | "wide" | "large";
};

const Overlay = ({
  side,
  isOpen,
  onClose,
  title,
  label,
  headStart,
  children,
  footer,
  dismissible = true,
  size = "regular",
}: OverlayProps & { side: Side }) => {
  const { t } = useI18n();
  const titleId = useId();
  const { from, opened } = useReplaced(isOpen, side);
  const still: string = from === side ? styles.panelStill : "";
  return (
    <ReactModal
      isOpen={isOpen}
      onRequestClose={onClose}
      onAfterOpen={opened}
      closeTimeoutMS={CLOSE_MS}
      shouldCloseOnEsc={dismissible}
      shouldCloseOnOverlayClick={dismissible}
      aria={title ? { labelledby: titleId } : undefined}
      contentLabel={title ? undefined : label}
      overlayClassName={{
        base: `${styles.scrim} ${side === "center" ? styles.center : styles.right} ${from ? styles.scrimStill : ""}`,
        afterOpen: styles.scrimOpen,
        beforeClose: styles.scrimClosing,
      }}
      className={{
        base:
          side === "center"
            ? `${styles.modal} ${size === "wide" ? styles.modalWide : size === "large" ? styles.modalLarge : ""} ${still}`
            : `${styles.drawer} ${still}`,
        afterOpen: styles.panelOpen,
        beforeClose: "",
      }}
    >
      {(title || headStart || dismissible) && (
        <div className={styles.head}>
          {title ? (
            <h2 id={titleId} className={styles.title}>
              {title}
            </h2>
          ) : (
            (headStart ?? <span />)
          )}
          {dismissible && <IconButton icon={XIcon} label={t("close")} onClick={onClose} />}
        </div>
      )}
      <div className={styles.body}>{children}</div>
      {footer && <div className={styles.foot}>{footer}</div>}
    </ReactModal>
  );
};

/** A dialog in the middle of the window, over the scrim. */
export const Modal = (props: OverlayProps) => <Overlay side="center" {...props} />;

/** A panel that slides in from the right: a transaction's or a contact's details. */
export const Drawer = (props: OverlayProps) => <Overlay side="right" {...props} />;
