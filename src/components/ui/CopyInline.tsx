import React from "react";
import { CheckIcon, CopyIcon } from "lucide-react";
import Icon from "./Icon";
import styles from "./Surface.module.css";
import { useCopy } from "../common/useCopy";

type CopyInlineProps = {
  /** What is copied. */
  value: string;
  /** What is shown, when not the value itself: a shortened address. */
  display?: React.ReactNode;
  /** Names the button: "Copy deposit address". */
  label: string;
  mono?: boolean;
  /** The snackbar's words: "Address copied to Clipboard". */
  note?: string;
};

/** A value in a detail row that copies itself when pressed; a snackbar says so and the icon turns to a check. */
const CopyInline = ({ value, display, label, mono, note }: CopyInlineProps) => {
  const { copied, copy } = useCopy();
  return (
    <button
      type="button"
      className={`${styles.copyInline} ${mono ? styles.detailMono : ""}`}
      title={value}
      aria-label={label}
      onClick={() => copy(value, note)}
    >
      <span className={`${styles.copyInlineText} ${display !== undefined ? styles.copyInlineShort : ""}`}>
        {display ?? value}
      </span>
      <span className={copied ? styles.copyInlineDone : undefined}>
        <Icon icon={copied ? CheckIcon : CopyIcon} size="sm" />
      </span>
    </button>
  );
};

export default CopyInline;
