import React, { useEffect, useRef, useState } from "react";
import { ArrowUpCircleIcon, CheckIcon, CopyIcon, ExternalLinkIcon, XIcon } from "lucide-react";
import { useI18n } from "../../../i18n/i18n";
import { ipcRenderer } from "../../../electronBridge";
import { takeReveal, useNewRelease } from "../../../updates/newRelease";
import Button from "../../ui/Button";
import IconButton from "../../ui/IconButton";
import { useCopy } from "../../common/useCopy";
import { IconTile } from "../../seedBackup/SeedParts";
import styles from "../Dashboard.module.css";

/** How long the notice stays lit when the version pill asks for it, as a fresh row in History. */
export const LIT_MS = 5000;

/** A newer release on GitHub. Installing it stays with the user. */
const UpdateNotice = () => {
  const { t } = useI18n();
  const { shown, dismiss, revealed } = useNewRelease();
  const { copied, copy } = useCopy(1500);
  const ref = useRef<HTMLDivElement>(null);
  const [lit, setLit] = useState<number>(0);

  // Asked for from the version pill on the server card, further down: in view
  // and lit, again from the start on every ask.
  useEffect(() => {
    if (!takeReveal(revealed)) return;
    ref.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
    setLit(revealed);
    const id = setTimeout(() => setLit(0), LIT_MS);
    return () => clearTimeout(id);
  }, [revealed]);

  if (!shown) return null;
  const title: string = t("updates.notice-title", { version: shown.version, build: shown.build });

  return (
    <div
      key={lit}
      ref={ref}
      className={`${styles.notice} ${styles.noticePlain} ${lit ? styles.noticeLit : ""}`}
      data-lit={lit > 0}
      role="status"
      aria-label={title}
    >
      <span className={styles.noticeBody}>
        <IconTile icon={ArrowUpCircleIcon} accent />
        <span className={styles.noticeText}>
          <strong>{title}</strong>
          <span className={styles.noticeSub}>{t("updates.notice-text")}</span>
        </span>
      </span>
      <span className={styles.noticeActions}>
        <Button
          variant="quiet"
          size="small"
          icon={copied ? CheckIcon : CopyIcon}
          onClick={() => copy(shown.url, t("txtcopied"))}
        >
          {t("updates.copy-link")}
        </Button>
        <Button
          variant="primary"
          size="small"
          icon={ExternalLinkIcon}
          onClick={() => ipcRenderer.invoke("shell:openExternal", shown.url)}
        >
          {t("updates.view-release")}
        </Button>
        <IconButton icon={XIcon} label={t("updates.dismiss")} onClick={dismiss} />
      </span>
    </div>
  );
};

export default UpdateNotice;
