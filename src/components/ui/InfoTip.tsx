import React, { useId, useState } from "react";
import { InfoIcon } from "lucide-react";
import Icon from "./Icon";
import styles from "./Overlay.module.css";
import buttonStyles from "./Button.module.css";

type InfoTipProps = {
  /** Names the button: what the tip explains. */
  label: string;
  children: React.ReactNode;
};

/** An info button that shows a short explanation while it is hovered or focused. */
const InfoTip = ({ label, children }: InfoTipProps) => {
  const [open, setOpen] = useState(false);
  const tipId = useId();
  return (
    <span className={styles.tip} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        aria-label={label}
        aria-describedby={open ? tipId : undefined}
        className={buttonStyles.iconButton}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
      >
        <Icon icon={InfoIcon} size="sm" />
      </button>
      {open && (
        <span role="tooltip" id={tipId} className={styles.tipBubble}>
          {children}
        </span>
      )}
    </span>
  );
};

export default InfoTip;
