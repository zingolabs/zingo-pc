import React from "react";
import { CopyIcon } from "lucide-react";
import Icon from "./Icon";
import styles from "./Surface.module.css";
import { useCopy } from "../common/useCopy";
import { useI18n } from "../../i18n/i18n";

type CopyInlineProps = {
  /** What is copied. */
  value: string;
  /** What is shown, when not the value itself: a shortened address. */
  display?: React.ReactNode;
  /** Names the button: "Copy deposit address". */
  label: string;
  mono?: boolean;
};

/** A value in a detail row that copies itself when pressed, and says so for a moment. */
const CopyInline = ({ value, display, label, mono }: CopyInlineProps) => {
  const { t } = useI18n();
  const { copied, copy } = useCopy(1500);
  return (
    <button
      type="button"
      className={`${styles.copyInline} ${mono ? styles.detailMono : ""}`}
      title={value}
      aria-label={label}
      onClick={() => copy(value)}
    >
      <span className={`${styles.copyInlineText} ${display !== undefined ? styles.copyInlineShort : ""}`}>
        {copied ? t("sendscreen.copied") : (display ?? value)}
      </span>
      <Icon icon={CopyIcon} size="sm" />
    </button>
  );
};

export default CopyInline;
