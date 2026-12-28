import React from "react";
import { ArrowUpCircleIcon, CheckIcon, CopyIcon, ExternalLinkIcon, XIcon } from "lucide-react";
import { useI18n } from "../../../i18n/i18n";
import { ipcRenderer } from "../../../electronBridge";
import { useNewRelease } from "../../../updates/newRelease";
import Button from "../../ui/Button";
import IconButton from "../../ui/IconButton";
import { useCopy } from "../../common/useCopy";
import { IconTile } from "../../seedBackup/SeedParts";
import styles from "../Dashboard.module.css";

/** A newer release on GitHub. Installing it stays with the user. */
const UpdateNotice = () => {
  const { t } = useI18n();
  const { shown, dismiss } = useNewRelease();
  const { copied, copy } = useCopy(1500);

  if (!shown) return null;

  return (
    <div className={`${styles.notice} ${styles.noticePlain}`} role="status">
      <span className={styles.noticeBody}>
        <IconTile icon={ArrowUpCircleIcon} accent />
        <span className={styles.noticeText}>
          <strong>{t("updates.notice-title", { version: shown.version, build: shown.build })}</strong>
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
