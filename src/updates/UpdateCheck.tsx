import { useContext, useEffect, useRef } from "react";
import { ContextApp } from "../context/ContextAppState";
import { useI18n } from "../i18n/i18n";
import { showSnackbar } from "../components/ui/Snackbar";
import { checkForRelease, confirmsLatest, storeUpdated, useNewRelease } from "./newRelease";

/** Seconds after Nym is ready before asking, so the request does not mark the launch. */
const MIN_WAIT_MS = 30_000;
const MAX_WAIT_MS = 180_000;
/** How long "up to date" stays: longer than a copy note, it is read rather than glanced at. */
const UP_TO_DATE_MS = 5000;
const randomWait = (): number => MIN_WAIT_MS + Math.random() * (MAX_WAIT_MS - MIN_WAIT_MS);

/**
 * Asks once a session, over Nym and only once it is ready: with no wallet open
 * there is no Nym client, and the question is never sent over clearnet.
 */
const UpdateCheck = ({ wait = randomWait }: { wait?: () => number }) => {
  const { t } = useI18n();
  const { mixnetView } = useContext(ContextApp);
  const { loaded, notify } = useNewRelease();
  const ready: boolean = mixnetView.statusKey === "mixnet.status.ready";
  const asked = useRef<boolean>(false);

  useEffect(() => {
    if (storeUpdated() || !loaded || !notify || !ready || asked.current) return;
    const id = setTimeout(() => {
      asked.current = true;
      checkForRelease().then((answer) => {
        if (confirmsLatest(answer)) showSnackbar(t("updates.up-to-date"), UP_TO_DATE_MS);
      });
    }, wait());
    return () => clearTimeout(id);
  }, [loaded, notify, ready, wait, t]);

  return null;
};

export default UpdateCheck;
