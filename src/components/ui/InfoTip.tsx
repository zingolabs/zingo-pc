import React, { useId, useLayoutEffect, useRef, useState } from "react";
import { InfoIcon } from "lucide-react";
import Icon from "./Icon";
import styles from "./Overlay.module.css";
import buttonStyles from "./Button.module.css";

/** The least room kept between the bubble and the window's edge. */
const EDGE_MARGIN = 8;

type InfoTipProps = {
  /** Names the button: what the tip explains. */
  label: string;
  children: React.ReactNode;
};

/** An info button that shows a short explanation while it is hovered or focused. */
const InfoTip = ({ label, children }: InfoTipProps) => {
  const [open, setOpen] = useState(false);
  const tipId = useId();
  const bubble = useRef<HTMLSpanElement>(null);
  /** How far the bubble moves from centred over the icon, to stay inside the window. */
  const [shift, setShift] = useState(0);

  useLayoutEffect(() => {
    if (!open || !bubble.current) {
      setShift(0);
      return;
    }
    const box = bubble.current.getBoundingClientRect();
    const overRight = box.right - (window.innerWidth - EDGE_MARGIN);
    const overLeft = EDGE_MARGIN - box.left;
    setShift(overRight > 0 ? -overRight : overLeft > 0 ? overLeft : 0);
  }, [open]);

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
        <span
          ref={bubble}
          role="tooltip"
          id={tipId}
          className={styles.tipBubble}
          style={shift ? { transform: `translateX(calc(-50% + ${shift}px))` } : undefined}
        >
          {children}
        </span>
      )}
    </span>
  );
};

export default InfoTip;
