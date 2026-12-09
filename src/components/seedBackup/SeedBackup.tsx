import React, { useContext, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { CheckIcon, EyeIcon, EyeOffIcon, KeyRoundIcon, PencilIcon } from "lucide-react";
import { ContextApp } from "../../context/ContextAppState";
import { useI18n } from "../../i18n/i18n";
import Button from "../ui/Button";
import { Checkbox } from "../ui/Choice";
import CopyInline from "../ui/CopyInline";
import Icon from "../ui/Icon";
import InfoTip from "../ui/InfoTip";
import { Modal } from "../ui/Modal";
import { InfoRows, SeedWordGrid } from "./SeedParts";
import { seedWords, useReveal } from "./useReveal";
import styles from "./SeedBackup.module.css";

type Step = "info" | "words" | "confirm" | "done";

/** How many words the user types back. */
const CHECKS = 3;

/** The time an accepted word stays green before the next one. */
const ACCEPT_MS = 480;

/** CHECKS distinct positions, 0-based, in ascending order. */
const pickPositions = (count: number): number[] => {
  const picks = new Set<number>();
  const random = new Uint32Array(1);
  while (picks.size < Math.min(CHECKS, count)) {
    crypto.getRandomValues(random);
    picks.add(random[0] % count);
  }
  return [...picks].sort((a, b) => a - b);
};

type SeedBackupProps = {
  onClose: () => void;
  /** Records the wallet as backed up, for the notice and the seed dialog. */
  markBackedUp: (walletId: number) => Promise<void>;
};

/**
 * Backing up the seed phrase: what to know, the words to write down, three
 * of them typed back, done. "Verify again" arrives at the check
 * (`state.step === "confirm"`), after the system confirms it is the user.
 */
const SeedBackup: React.FC<SeedBackupProps> = ({ onClose, markBackedUp }) => {
  const { t } = useI18n();
  const location = useLocation();
  const { currentWallet, birthday } = useContext(ContextApp);
  const startAtCheck: boolean = (location.state as { step?: string } | null)?.step === "confirm";
  const { secrets, busy, error, osAuth, reveal } = useReveal(true);

  const [step, setStep] = useState<Step>("info");
  const [veiled, setVeiled] = useState<boolean>(true);
  const [wroteDown, setWroteDown] = useState<boolean>(false);
  const [positions, setPositions] = useState<number[]>([]);
  const [index, setIndex] = useState<number>(0);
  const [typed, setTyped] = useState<string>("");
  const [status, setStatus] = useState<"idle" | "ok" | "err">("idle");
  const [focused, setFocused] = useState<boolean>(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const words: string[] = secrets ? seedWords(secrets.seed) : [];
  const walletName: string = currentWallet?.alias ?? "";
  const birthdayText: string = birthday ? birthday.toLocaleString() : "";

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  const startCheck = (count: number) => {
    setPositions(pickPositions(count));
    setIndex(0);
    setTyped("");
    setStatus("idle");
    setStep("confirm");
  };

  // Once revealed, the words are on hand: Continue goes straight on.
  const proceed = () => (secrets ? setStep("words") : reveal());

  // When the system said yes: the words, or the check for "Verify again".
  const revealedOnce = useRef<boolean>(false);
  useEffect(() => {
    if (!secrets || revealedOnce.current) return;
    revealedOnce.current = true;
    if (startAtCheck) {
      setPositions(pickPositions(seedWords(secrets.seed).length));
      setStep("confirm");
    } else {
      setStep("words");
    }
  }, [secrets, startAtCheck]);

  // "Verify again" asks the system at once: there is nothing to read first.
  const askedOnce = useRef<boolean>(false);
  useEffect(() => {
    if (!startAtCheck || askedOnce.current) return;
    askedOnce.current = true;
    reveal();
  }, [startAtCheck, reveal]);

  useEffect(() => {
    if (step === "confirm") inputRef.current?.focus();
  }, [step, index]);

  const target: string = positions.length > 0 ? (words[positions[index]] ?? "") : "";

  const type = (raw: string) => {
    if (status === "ok") return;
    setTyped(
      raw
        .replace(/[^a-zA-Z]/g, "")
        .toLowerCase()
        .slice(0, target.length),
    );
    setStatus("idle");
  };

  const submit = () => {
    if (status === "ok" || !typed) return;
    if (typed !== target) {
      setStatus("err");
      return;
    }
    setStatus("ok");
    timerRef.current = setTimeout(async () => {
      if (index >= positions.length - 1) {
        if (currentWallet) await markBackedUp(currentWallet.id);
        setStep("done");
      } else {
        setIndex(index + 1);
        setTyped("");
        setStatus("idle");
      }
    }, ACCEPT_MS);
  };

  if (step === "info") {
    return (
      <Modal
        isOpen
        onClose={onClose}
        size="large"
        title={t("seedbackup.info-title")}
        footer={
          <>
            <Button variant="quiet" onClick={onClose}>
              {t("seedbackup.not-now")}
            </Button>
            <Button variant="primary" busy={busy} onClick={proceed}>
              {busy ? (osAuth ? t("seedbackup.authenticating") : t("seedbackup.confirming")) : t("seedbackup.continue")}
            </Button>
          </>
        }
      >
        <p className={styles.text}>{t("seedbackup.info-sub-wallet", { name: walletName })}</p>
        <InfoRows
          rows={[
            { icon: KeyRoundIcon, text: t("seedbackup.info-access") },
            { icon: PencilIcon, text: t("seedbackup.info-paper") },
            { icon: EyeOffIcon, text: t("seedbackup.info-private") },
          ]}
        />
        {!!error && <p className={styles.error}>{t("seedbackup.load-error")}</p>}
      </Modal>
    );
  }

  if (step === "words") {
    return (
      <Modal
        isOpen
        onClose={onClose}
        size="large"
        title={t("seedbackup.words-title")}
        footer={
          <>
            <Button variant="quiet" onClick={() => setStep("info")}>
              {t("seedbackup.back")}
            </Button>
            <Button variant="primary" disabled={!wroteDown} onClick={() => startCheck(words.length)}>
              {t("seedbackup.saved")}
            </Button>
          </>
        }
      >
        <p className={styles.text}>{t("seedbackup.words-sub-pc", { n: words.length, checks: CHECKS })}</p>
        <SeedWordGrid words={words} columns={4} veiled={veiled} />
        <div className={styles.birthdayRow}>
          <span className={styles.birthdayLabel}>
            {t("seedbackup.birthday")}
            <InfoTip label={t("seedbackup.birthday")}>
              {t("seedbackup.birthday-tip-title")} {t("seedbackup.birthday-tip-body")}
            </InfoTip>
          </span>
          <CopyInline value={String(birthday ?? "")} display={birthdayText} label={t("seedbackup.birthday")} mono />
        </div>
        <div className={styles.veilRow}>
          <Button
            variant="secondary"
            size="small"
            icon={veiled ? EyeIcon : EyeOffIcon}
            onClick={() => setVeiled(!veiled)}
          >
            {veiled ? t("seedbackup.show-words") : t("seedbackup.hide-words")}
          </Button>
          {/* The words are not copyable: any other program running as this
              user can read the clipboard. */}
          <span className={styles.small}>{t("seedbackup.no-clipboard")}</span>
        </div>
        <Checkbox checked={wroteDown} onChange={(e) => setWroteDown(e.target.checked)} label={t("seedbackup.paper")} />
      </Modal>
    );
  }

  if (step === "confirm") {
    const position: number = (positions[index] ?? 0) + 1;
    const done: number = index + (status === "ok" ? 1 : 0);
    return (
      <Modal
        isOpen
        onClose={onClose}
        size="large"
        title={t("seedbackup.confirm-title")}
        footer={
          <>
            <Button
              variant="quiet"
              disabled={!secrets}
              onClick={() => {
                setVeiled(false);
                setStep("words");
              }}
            >
              {t("seedbackup.view-phrase")}
            </Button>
            <Button variant="primary" disabled={!typed || status === "ok"} onClick={submit}>
              {t("seedbackup.confirm")}
            </Button>
          </>
        }
      >
        <p className={styles.text}>
          {t("seedbackup.confirm-sub-pc", { i: Math.min(index + 1, CHECKS), n: positions.length })}
        </p>
        <div className={styles.segments} aria-hidden="true">
          {positions.map((_, i) => (
            <span key={i} className={`${styles.segment} ${i < done ? styles.segmentDone : ""}`}>
              <span className={styles.segmentFill} />
            </span>
          ))}
        </div>
        <div className={styles.checkBox}>
          <div className={styles.wordN}>{t("seedbackup.word-n", { n: position })}</div>
          <div className={styles.small}>{t("seedbackup.word-hint")}</div>
          <div
            className={`${styles.slotField} ${focused ? styles.slotFocused : ""} ${
              status === "ok" ? styles.slotOk : status === "err" ? styles.slotErr : ""
            }`}
          >
            <div className={styles.slots} aria-hidden="true">
              {Array.from({ length: target.length }, (_, i) => {
                const tone =
                  status === "ok"
                    ? styles.slotLineOk
                    : status === "err"
                      ? styles.slotLineErr
                      : i < typed.length
                        ? styles.slotLineFill
                        : focused && i === typed.length
                          ? styles.slotLineNow
                          : "";
                return (
                  <span key={i} className={`${styles.slot} ${tone}`}>
                    {typed[i] ?? ""}
                  </span>
                );
              })}
            </div>
            <input
              ref={inputRef}
              className={styles.hiddenInput}
              type="text"
              autoComplete="off"
              spellCheck={false}
              aria-label={t("seedbackup.word-n", { n: position })}
              maxLength={target.length}
              value={typed}
              onChange={(e) => type(e.target.value)}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  submit();
                }
              }}
            />
            {status === "ok" && (
              <span className={styles.slotCheck}>
                <Icon icon={CheckIcon} size="sm" />
              </span>
            )}
          </div>
          <div className={styles.wrong} role="alert">
            {status === "err" ? t("seedbackup.word-wrong", { n: position }) : ""}
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="large"
      title={t("seedbackup.done-modal")}
      footer={
        <Button variant="primary" onClick={onClose}>
          {t("seedbackup.done")}
        </Button>
      }
    >
      <div className={styles.done}>
        <span className={styles.doneCircle}>
          <Icon icon={CheckIcon} size="lg" />
        </span>
        <div className={styles.doneTitle}>{t("seedbackup.done-title")}</div>
        <p className={styles.text}>
          {t("seedbackup.done-body-pc", { name: walletName, n: words.length, birthday: birthdayText })}
        </p>
      </div>
    </Modal>
  );
};

export default SeedBackup;
