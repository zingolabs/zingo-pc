import React, { useContext } from "react";
import { useNavigate } from "react-router-dom";
import { PlusIcon, RotateCwIcon, SlidersHorizontalIcon, Trash2Icon, TriangleAlertIcon, WalletIcon } from "lucide-react";
import { ContextApp } from "../../../context/ContextAppState";
import { useI18n } from "../../../i18n/i18n";
import routes from "../../../constants/routes.json";
import { Card } from "../../ui/Card";
import { EmptyState } from "../../ui/EmptyState";
import Button from "../../ui/Button";
import Icon from "../../ui/Icon";
import styles from "../Dashboard.module.css";

/** No wallet yet: the one thing to do is add one. */
export const NoWallet = () => {
  const { t } = useI18n();
  const navigate = useNavigate();
  return (
    <Card>
      <EmptyState
        icon={WalletIcon}
        title={t("dashboard.no-wallets")}
        action={
          <Button
            variant="primary"
            icon={PlusIcon}
            onClick={() => navigate(routes.ADDNEWWALLET, { state: { mode: "addnew" } })}
          >
            {t("wallets.add")}
          </Button>
        }
      />
    </Card>
  );
};

/** The current wallet would not open: try again first, then its settings, then delete it. */
export const WalletOpenError = () => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { currentWalletOpenError, reopenWallet } = useContext(ContextApp);
  return (
    <Card>
      <div className={styles.unavailable}>
        <span className={styles.dangerTile}>
          <Icon icon={TriangleAlertIcon} size="token-lg" />
        </span>
        <div className={styles.unavailableBody}>
          <h2 className={styles.title}>{t("dashboard.open-error-title")}</h2>
          <div className={styles.unavailableText}>{currentWalletOpenError}</div>
          <div className={styles.buttonRow}>
            {/* First and least drastic: many open failures are a server blip or
                a sync still settling, and going round again clears them. */}
            <Button variant="primary" icon={RotateCwIcon} onClick={reopenWallet}>
              {t("history.try-again")}
            </Button>
            <Button
              variant="secondary"
              icon={SlidersHorizontalIcon}
              onClick={() => navigate(routes.ADDNEWWALLET, { state: { mode: "settings" } })}
            >
              {t("wallets.settings")}
            </Button>
            <Button
              variant="dangerText"
              icon={Trash2Icon}
              onClick={() => navigate(routes.ADDNEWWALLET, { state: { mode: "delete" } })}
            >
              {t("dashboard.delete-wallet")}
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
};
