import React, { useCallback, useContext, useEffect, useRef, useState } from "react";
import { CheckIcon, CircleAlertIcon } from "lucide-react";
import Utils from "../../utils/utils";
import { ContextApp } from "../../context/ContextAppState";
import RPC from "../../rpc/rpc";
import { useI18n } from "../../i18n/i18n";
import { useDiscreet } from "../common/useDiscreet";
import AlertBanner from "../ui/AlertBanner";
import { StatusPill, type Tone } from "../ui/Badge";
import Button from "../ui/Button";
import { DetailList, DetailRow } from "../ui/DetailList";
import Icon from "../ui/Icon";
import { Modal } from "../ui/Modal";
import { ProgressBar, ProgressRing } from "../ui/Progress";
import { Segmented } from "../ui/Segmented";
import { SimulationBand, StateCenter } from "./MigrationArt";
import { FfiBatchReport, FfiBatchStatus, FfiPlan, FfiStatus } from "./privateMigrationTypes";
import styles from "./Migration.module.css";

// Private migration — the true scheduled (split) path, mirroring zingo-mobile's
// MigrationSplitting flow. zingolib only exposes step primitives; the client
// orchestrates:
//
//   Phase 1 — Split. start_ironwood_migration(plan_hash, per_bucket) schedules
//   the migration, then we drive continue_note_splitting() one step per tick
//   until "splitting_complete". Each tick either builds+broadcasts the next
//   round of Orchard self-sends (slow: Halo2 proving) or reports what the round
//   is waiting on. The loop RELIES on the app's continuous background sync to
//   bring in the confirmations the next tick observes.
//
//   Phase 2 — Send batches. Once splitting completes the parts are bound and
//   scheduled into time windows; the background auto_broadcast_if_due (driven
//   from the sync loop) ships each window's batch while the app is open. This
//   screen then just shows the schedule.
//
// If the app dies mid-flight, migration_status() on re-entry lands the user on
// the right step instead of an empty view (the rescue path).
type Step = "plan" | "splitting" | "scheduled";

// Round-granular truth is all the splitting API offers (no per-tx build side
// channel like the drain's): a row is queued until its round broadcasts, sent
// until its txid leaves the pending list, then confirmed.
type TxStatus = "queued" | "sent" | "confirmed";
type RowData = { round: number; label: string; txid: string | null; status: TxStatus };

// How often the driver re-checks a pending round. Confirmations land with new
// blocks, so a 15s cadence notices them promptly without hammering the wallet.
const POLL_MS = 15 * 1000;

// Spacing between sequential part broadcasts in a "Send now" tap, so a multi-part
// batch never leaves simultaneously. Matches zingo-mobile's BATCH_SEND_SPACING_MS.
const BATCH_SEND_SPACING_MS = 3000;

// The cadence is zingolib's per_bucket (k_max): at most this many parts share a
// window. Fewer per window spreads the parts over more windows.
type Pace = "fast" | "balanced" | "slow";
const PER_BUCKET: Record<Pace, number> = { fast: 8, balanced: 4, slow: 1 };

// zingolib's MigrationParams.target_sessions: the scheduler puts
// clamp(ceil(parts / 6), 1, k_max) parts in each window.
const TARGET_SESSIONS = 6;

/** How many windows the schedule will use for these parts at this cadence. */
export const plannedBatches = (parts: number, perBucket: number): number => {
  if (parts <= 0) return 0;
  const k = Math.min(Math.max(Math.ceil(parts / TARGET_SESSIONS), 1), Math.max(perBucket, 1));
  return Math.ceil(parts / k);
};

type PrivateMigrationProps = {
  currencyName: string;
  /** Confirmed Orchard, for the texts that name the amount. */
  orchardBalance: number;
  // Dry-run: the plan is computed and shown, but nothing can be sent because
  // Ironwood is not active yet.
  simulation: boolean;
  activationHeight: number;
  walletHeight: number;
  // Chain tip (server latest block), for the block-based "next window opens at
  // block X (you're at Y)" line — height-gated, like mobile's MigrationStatus.
  latestBlock: number;
  onBack: () => void;
  onExit: () => void;
};

const zatsToZec = (z: number): number => z / 100_000_000;
const fmt = (zec: number): string => Utils.maxPrecisionTrimmed(zec);
const fmtZats = (z: number): string => fmt(zatsToZec(z));

// A list of amounts (zats) collapsed to grouped text, largest first, with
// repeats shown as a count: [10,10,10,1,1,1,1,1] -> "10 (3x), 1 (5x)".
const groupZats = (values: number[]): string => {
  const groups: { value: number; count: number }[] = [];
  for (const v of values) {
    const existing = groups.find((g) => g.value === v);
    if (existing) existing.count += 1;
    else groups.push({ value: v, count: 1 });
  }
  groups.sort((a, b) => b.value - a.value);
  return groups.map((g) => (g.count > 1 ? `${fmtZats(g.value)} (${g.count}x)` : fmtZats(g.value))).join(", ");
};

const rowsFromPlan = (p: FfiPlan): RowData[] =>
  p.split_rounds.flatMap((round, r) =>
    round.map((tx) => ({ round: r, label: groupZats(tx.outputs), txid: null, status: "queued" as TxStatus })),
  );

// Round N only builds after round N-1's outputs confirmed: mark every earlier
// round confirmed, the just-broadcast round sent.
const applyBroadcast = (prev: RowData[], round: number, txids: string[]): RowData[] => {
  let assigned = 0;
  return prev.map((row) => {
    if (row.round < round) return { ...row, status: "confirmed" as TxStatus };
    if (row.round === round) {
      const txid = txids[assigned] ?? null;
      assigned += 1;
      return { ...row, txid, status: "sent" as TxStatus };
    }
    return row;
  });
};

// A sent row whose txid is no longer in the pending list has confirmed.
const applyPending = (prev: RowData[], pending: string[]): RowData[] => {
  const stillPending = new Set(pending);
  return prev.map((row) =>
    row.status === "sent" && row.txid && !stillPending.has(row.txid)
      ? { ...row, status: "confirmed" as TxStatus }
      : row,
  );
};

const PrivateMigration: React.FC<PrivateMigrationProps> = ({
  currencyName,
  orchardBalance,
  simulation,
  activationHeight,
  walletHeight,
  latestBlock,
  onBack,
  onExit,
}) => {
  const { t } = useI18n();
  const { hide } = useDiscreet();
  const { mixnetView } = useContext(ContextApp);
  // The migration's transactions travel over Nym while it is on for the session.
  const sendVariant = mixnetView.statusKey !== "mixnet.status.off" ? "nym" : "primary";
  const [step, setStep] = useState<Step>("plan");
  const [plan, setPlan] = useState<FfiPlan | null>(null);
  const [loadingPlan, setLoadingPlan] = useState<boolean>(true);
  const [pace, setPace] = useState<Pace>("balanced");
  const [rows, setRows] = useState<RowData[]>([]);
  const [headline, setHeadline] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [schedule, setSchedule] = useState<FfiStatus | null>(null);

  // User-triggered "Send now" (execute_due_parts) for the overdue windows.
  const [sending, setSending] = useState<boolean>(false);
  const [sendStatus, setSendStatus] = useState<{ total: number; sent: number } | null>(null);
  const [sendReport, setSendReport] = useState<FfiBatchReport | null>(null);
  const [sendError, setSendError] = useState<string>("");
  // Catching up missed windows broadcasts them together (a correlated burst), so
  // the button reveals an explicit disclosure the user must confirm before it fires.
  const [confirmingSend, setConfirmingSend] = useState<boolean>(false);
  // Two-step cancel: the button reveals a confirm, since abandoning the schedule
  // is destructive (though the funds stay safe in Orchard).
  const [confirmingCancel, setConfirmingCancel] = useState<boolean>(false);
  const [cancelling, setCancelling] = useState<boolean>(false);

  const cancelledRef = useRef<boolean>(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const totalTxsRef = useRef<number>(0);

  const roundCount = plan ? plan.split_rounds.length : 0;
  const zec = (value: number): string => hide(`${fmt(value)} ${currencyName}`);
  const zats = (value: number): string => hide(`${fmtZats(value)} ${currencyName}`);
  const simSuffix: string = simulation ? t("migration.sim-suffix") : "";

  // Cancel any in-flight loop/timer on unmount.
  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      if (timerRef.current) clearTimeout(timerRef.current);
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  // Keep the schedule live: parts confirm and new windows arm as blocks
  // arrive, so re-read status every 10s while it is shown.
  useEffect(() => {
    if (step !== "scheduled") return;
    let active = true;
    const id = setInterval(async () => {
      const s = await RPC.fetchMigrationStatus();
      if (active && s) setSchedule(s);
    }, 10_000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [step]);

  const goScheduled = useCallback(async () => {
    const status = await RPC.fetchMigrationStatus();
    if (cancelledRef.current) return;
    setSchedule(status);
    setStep("scheduled");
  }, []);

  // The splitting loop. One driver call per tick: build+broadcast the next round
  // (slow), report the pending round's remaining txids (fast), or report
  // completion. Between ticks the app's background sync brings in the
  // confirmations the next tick observes. Stable (functional setState + refs).
  const drive = useCallback(async () => {
    if (cancelledRef.current) return;
    const { step: s, error: e } = await RPC.continueNoteSplitting();
    if (cancelledRef.current) return;

    if (e || !s) {
      // A transmit failure leaves a reconcilable state; Retry re-enters the loop.
      setError(e || t("migration.split-malformed"));
      return;
    }

    if (s.step === "splitting_complete") {
      setRows((prev) => prev.map((row) => ({ ...row, status: "confirmed" as TxStatus })));
      await goScheduled();
      return;
    }

    if (s.step === "round_broadcast") {
      setRows((prev) => applyBroadcast(prev, s.round, s.txids));
      setHeadline(
        roundCount > 1
          ? t("migration.split-confirming-round", { i: s.round + 1, n: roundCount })
          : t("migration.split-confirming-one"),
      );
      timerRef.current = setTimeout(drive, POLL_MS);
      return;
    }

    // awaiting_confirmation: pending lists what is still in flight; empty means
    // confirmed but the anchor hasn't reached the outputs yet.
    setRows((prev) => applyPending(prev, s.pending));
    setHeadline(
      s.pending.length === 0
        ? roundCount > 1
          ? t("migration.split-next-round")
          : t("migration.split-finalizing")
        : t("migration.split-confirming"),
    );
    timerRef.current = setTimeout(drive, POLL_MS);
  }, [roundCount, goScheduled, t]);

  // Load the plan, or — if a migration is already in progress — resume where it
  // stands (rescue re-entry) instead of showing an empty plan view.
  useEffect(() => {
    let active = true;
    (async () => {
      if (!simulation) {
        const status = await RPC.fetchMigrationStatus();
        if (!active) return;
        const phase = status?.phase;
        if (phase) {
          if (phase.kind === "parts_scheduled" || phase.kind === "complete") {
            setSchedule(status);
            setStep("scheduled");
            setLoadingPlan(false);
            return;
          }
          if (phase.kind === "note_splitting" || phase.kind === "planned") {
            // Coarse rows: one per pending transaction, values unknown.
            const round = phase.kind === "note_splitting" ? phase.round : 0;
            const pending = phase.kind === "note_splitting" ? phase.pending_txids : [];
            setRows(pending.map((txid) => ({ round, label: "", txid, status: "sent" as TxStatus })));
            setHeadline(t("migration.split-resuming"));
            setStep("splitting");
            setLoadingPlan(false);
            cancelledRef.current = false;
            drive();
            return;
          }
        }
      }
      const p = await RPC.planIronwoodMigration();
      if (!active) return;
      setPlan(p);
      setLoadingPlan(false);
    })();
    return () => {
      active = false;
    };
  }, [simulation, drive, t]);

  const start = useCallback(async () => {
    if (!plan) return;
    const built = rowsFromPlan(plan);
    totalTxsRef.current = built.length;
    setRows(built);
    setError("");
    setHeadline(t("migration.split-starting"));
    setStep("splitting");
    const startError = await RPC.startIronwoodMigration(plan.plan_hash, PER_BUCKET[pace]);
    if (cancelledRef.current) return;
    if (startError) {
      setError(t("migration.start-failed", { error: startError }));
      return;
    }
    cancelledRef.current = false;
    drive();
  }, [plan, pace, drive, t]);

  const retry = useCallback(() => {
    setError("");
    cancelledRef.current = false;
    drive();
  }, [drive]);

  // User-triggered send of the missed windows' parts, folded in by the engine.
  // This is the DISCLOSED path. A 400ms poll mirrors the live progress while
  // the tap runs.
  const sendNow = useCallback(async () => {
    setConfirmingSend(false);
    setSending(true);
    setSendReport(null);
    setSendError("");
    setSendStatus(null);
    pollRef.current = setInterval(async () => {
      const s = await RPC.executeDuePartsStatus();
      if (!cancelledRef.current) setSendStatus(s);
    }, 400);
    const { report, error: e } = await RPC.executeDueParts(BATCH_SEND_SPACING_MS);
    if (pollRef.current) clearInterval(pollRef.current);
    if (cancelledRef.current) return;
    setSendStatus(null);
    setSending(false);
    if (e) setSendError(e);
    else setSendReport(report);
    const s = await RPC.fetchMigrationStatus();
    if (!cancelledRef.current && s) setSchedule(s);
  }, []);

  // Abandon the in-progress migration and return to a fresh plan. The bound
  // notes go back to spendable Orchard; anything already in Ironwood stays.
  // Re-planning here lets the user start over cleanly (e.g. a legacy migration
  // stranded by an engine upgrade).
  const cancelMigration = useCallback(async () => {
    setCancelling(true);
    await RPC.cancelIronwoodMigration();
    if (cancelledRef.current) return;
    setConfirmingCancel(false);
    setCancelling(false);
    setSchedule(null);
    setSendReport(null);
    setSendError("");
    setStep("plan");
    setLoadingPlan(true);
    const p = await RPC.planIronwoodMigration();
    if (cancelledRef.current) return;
    setPlan(p);
    setLoadingPlan(false);
  }, []);

  // Acknowledge a finished migration: clear the lingering "complete" state (funds
  // are already in Ironwood, so this is non-destructive) and leave. Mirrors the
  // Dashboard banner's Dismiss.
  const dismissComplete = useCallback(async () => {
    await RPC.cancelIronwoodMigration();
    onExit();
  }, [onExit]);

  // ---------- Review the plan + choose the pace, then start ----------
  if (step === "plan") {
    const totalFee = plan ? zatsToZec(plan.split_fee + plan.parts_fee) : 0;
    const splitTxCount = plan ? plan.split_rounds.reduce((n, round) => n + round.length, 0) : 0;
    const blocksToGo = Math.max(activationHeight - walletHeight, 0);
    const empty = !loadingPlan && (!plan || plan.parts.length === 0);
    return (
      <Modal
        isOpen
        size="large"
        onClose={onExit}
        title={`${t("migration.review-title")}${simSuffix}`}
        footer={
          <>
            <Button variant="quiet" onClick={onBack}>
              {t("migration.back")}
            </Button>
            {!empty && (
              <Button
                variant={sendVariant}
                disabled={loadingPlan || simulation || mixnetView.sendBlocked}
                onClick={start}
              >
                {t("migration.start-split")}
              </Button>
            )}
          </>
        }
      >
        {simulation && <SimulationBand>{t("migration.sim-band")}</SimulationBand>}
        {loadingPlan ? (
          <StateCenter
            mark={<ProgressRing label={t("migration.reading")} size={24} />}
            tone="working"
            title={t("migration.reading")}
          />
        ) : empty || !plan ? (
          <AlertBanner tone="info">{t("migration.nothing")}</AlertBanner>
        ) : (
          <>
            <Segmented<Pace>
              label={t("migration.pace")}
              value={pace}
              onChange={setPace}
              fill
              options={[
                { value: "fast", label: t("migration.pace-fast") },
                { value: "balanced", label: t("migration.pace-balanced") },
                { value: "slow", label: t("migration.pace-slow") },
              ]}
            />
            <DetailList>
              <DetailRow label={t("migration.amount")} value={zats(plan.parts.reduce((n, p) => n + p, 0))} />
              <DetailRow
                label={t("migration.batches")}
                value={t("migration.batches-value", {
                  n: plannedBatches(plan.parts.length, PER_BUCKET[pace]),
                  parts: plan.parts.length,
                })}
              />
              <DetailRow
                label={t("migration.denominations")}
                mono
                value={hide(`${groupZats(plan.parts)} ${currencyName}`)}
              />
              {splitTxCount > 0 && <DetailRow label={t("migration.split-txs")} value={splitTxCount} />}
              <DetailRow label={t("migration.total-fees")} value={`${fmt(totalFee)} ${currencyName}`} />
              {plan.stranded > 0 && <DetailRow label={t("migration.left-dust")} value={zats(plan.stranded)} />}
            </DetailList>
            <AlertBanner tone="info" title={t("migration.zip318-title")}>
              {t("migration.zip318-text")}
            </AlertBanner>
            <p className={styles.small}>
              {splitTxCount > 0
                ? t("migration.rounds-note", { n: plan.split_rounds.length })
                : t("migration.rounds-none")}
            </p>
            {simulation && (
              <AlertBanner tone="info" title={t("migration.sim-title")}>
                {t("migration.sim-text", {
                  block: activationHeight.toLocaleString(),
                  left: blocksToGo.toLocaleString(),
                })}
              </AlertBanner>
            )}
          </>
        )}
      </Modal>
    );
  }

  // ---------- Phase 1: driving the split loop ----------
  if (step === "splitting") {
    const confirmedCount = rows.filter((r) => r.status === "confirmed").length;
    const sentCount = rows.filter((r) => r.status === "sent").length;
    const total = totalTxsRef.current;
    const progress = total > 0 ? Math.min(1, (confirmedCount * 2 + sentCount) / (2 * total)) : 0;
    const pill = (s: TxStatus) =>
      s === "confirmed" ? (
        <StatusPill tone="accent">{t("migration.status-confirmed")}</StatusPill>
      ) : s === "sent" ? (
        <StatusPill tone="muted">{t("migration.status-sending")}</StatusPill>
      ) : (
        <StatusPill tone="muted">{t("migration.status-queued")}</StatusPill>
      );
    return (
      <Modal
        isOpen
        size="large"
        onClose={onExit}
        title={t("migration.split-title")}
        footer={
          error ? (
            <>
              <Button variant="quiet" onClick={onExit}>
                {t("migration.close")}
              </Button>
              <Button variant={sendVariant} disabled={mixnetView.sendBlocked} onClick={retry}>
                {t("migration.retry")}
              </Button>
            </>
          ) : (
            <Button variant="primary" onClick={onExit}>
              {t("migration.keep-background")}
            </Button>
          )
        }
      >
        {error ? (
          <>
            <StateCenter
              mark={<Icon icon={CircleAlertIcon} size="lg" />}
              tone="danger"
              title={t("migration.split-failed")}
            >
              {t("migration.split-safe")}
            </StateCenter>
            <AlertBanner tone="danger">
              <span className={styles.errorDetail}>{error}</span>
            </AlertBanner>
          </>
        ) : (
          <>
            <StateCenter mark={<ProgressRing label={headline} size={24} />} tone="working" title={headline}>
              {t("migration.split-text", { amount: zec(orchardBalance) })}
            </StateCenter>
            {total > 0 && <ProgressBar label={t("migration.split-title")} value={progress} />}
            {rows.length > 0 && (
              <ul className={styles.list}>
                {rows.map((row, i) => (
                  <li key={i} className={styles.row}>
                    <div>
                      <div className={styles.rowTitle}>{t("migration.split-tx", { n: i + 1 })}</div>
                      {row.label && <div className={styles.rowSub}>{hide(`${row.label} ${currencyName}`)}</div>}
                    </div>
                    {pill(row.status)}
                  </li>
                ))}
              </ul>
            )}
            <p className={styles.small}>{t("migration.split-keep-open")}</p>
          </>
        )}
      </Modal>
    );
  }

  // ---------- Phase 2: split done, batches scheduled ----------
  // Every batch, numbered 1..N, with its live state, gated by block height.
  // Anchor + send-by are block numbers, never wall-clock.
  const batches = schedule?.batches ?? [];
  const batchesTotal = batches.length;
  const batchesConfirmed = batches.filter((b) => b.status === "confirmed").length;
  const complete = schedule?.phase?.kind === "complete" || (batchesTotal > 0 && batchesConfirmed === batchesTotal);

  if (complete) {
    return (
      <Modal
        isOpen
        size="large"
        onClose={onExit}
        title={t("migration.complete-title")}
        footer={
          <Button variant="primary" onClick={dismissComplete}>
            {t("migration.done")}
          </Button>
        }
      >
        <StateCenter
          mark={<Icon icon={CheckIcon} size="lg" />}
          tone="done"
          title={t("migration.complete-batches", { n: batchesTotal })}
        >
          {t("migration.complete-text")}
        </StateCenter>
      </Modal>
    );
  }

  // The current window ("open") is the auto-broadcaster's job — it fires
  // on-time while the app runs. The manual disclosed send is ONLY for windows
  // MISSED while the app was closed ("overdue").
  const overdueCount = batches.filter((b) => b.status === "overdue").length;
  const openExists = batches.some((b) => b.status === "open");
  // "Late": window passed but still within the slip tolerance — not yet
  // recoverable, so no button; just tell the user it will be shortly.
  const slippedExists = batches.some((b) => b.status === "slipped");

  const badge = (status: FfiBatchStatus): React.ReactNode => {
    if (status === "overdue") {
      return (
        <Button
          variant="secondary"
          size="small"
          className={styles.overdueSend}
          disabled={sending || simulation}
          onClick={() => setConfirmingSend(true)}
        >
          {t("migration.batch-overdue-send")}
        </Button>
      );
    }
    const look: Record<Exclude<FfiBatchStatus, "overdue">, { tone: Tone; label: string }> = {
      confirmed: { tone: "accent", label: t("migration.status-confirmed") },
      open: { tone: "nym", label: t("migration.batch-open") },
      slipped: { tone: "warning", label: t("migration.batch-late") },
      sending: { tone: "muted", label: t("migration.status-sending") },
      rebuilding: { tone: "muted", label: t("migration.batch-rebuilding") },
      invalid: { tone: "danger", label: t("migration.batch-invalid") },
      scheduled: { tone: "muted", label: t("migration.batch-scheduled") },
    };
    const { tone, label } = look[status];
    return <StatusPill tone={tone}>{label}</StatusPill>;
  };

  // execute_due_parts returns Ok even when nothing sends: the per-part outcome
  // carries why. Break it down so "0 of N" is never a dead end.
  //   slid    -> can't be witnessed yet; a full sync draws it, then it sends.
  //   not_due -> its window hasn't opened yet.
  //   failed  -> the server rejected it (reason shown).
  const reportText = (report: FfiBatchReport): string => {
    const count = (k: string) => report.outcomes.filter((o) => o.result.kind === k).length;
    const failed = report.outcomes.find((o) => o.result.kind === "failed");
    const reason = report.halted ?? (failed && failed.result.kind === "failed" ? failed.result.error : null);
    return [
      t("migration.report-sent", { n: count("sent"), total: report.outcomes.length }),
      count("slid") > 0 ? t("migration.report-slid", { n: count("slid") }) : "",
      count("not_due") > 0 ? t("migration.report-not-due", { n: count("not_due") }) : "",
      reason ? t("migration.report-rejected", { reason }) : "",
    ]
      .filter(Boolean)
      .join(" ");
  };

  const nextWake = schedule?.next_wakes[0];

  return (
    <Modal
      isOpen
      size="large"
      onClose={onExit}
      title={`${t("migration.schedule-title")}${simSuffix}`}
      footer={
        <>
          {!confirmingCancel && (
            <Button variant="dangerText" size="small" onClick={() => setConfirmingCancel(true)}>
              {t("migration.cancel-schedule")}
            </Button>
          )}
          <Button variant="primary" onClick={onExit}>
            {t("migration.keep-background")}
          </Button>
        </>
      }
    >
      <div className={styles.summary}>
        <span>
          {t("migration.schedule-summary", { done: batchesConfirmed, total: batchesTotal })}{" "}
          <span className={styles.tip}>#{latestBlock.toLocaleString()}</span>
        </span>
      </div>
      <ProgressBar
        label={t("migration.schedule-title")}
        value={batchesTotal > 0 ? batchesConfirmed / batchesTotal : 0}
        tone="accent"
      />
      {schedule && (
        <DetailList>
          <DetailRow label={t("migration.in-ironwood")} value={zats(schedule.value_migrated)} />
          <DetailRow label={t("migration.left-orchard")} value={zats(schedule.orchard_confirmed_spendable)} />
        </DetailList>
      )}

      {/* An OPEN window sends automatically: say so, so it doesn't read as stuck. */}
      {openExists && overdueCount === 0 && <p className={styles.small}>{t("migration.open-note")}</p>}
      {slippedExists && overdueCount === 0 && <p className={styles.small}>{t("migration.late-note")}</p>}
      {nextWake && (
        <p className={styles.small}>
          {latestBlock >= nextWake.boundary
            ? t("migration.window-open", {
                block: nextWake.boundary.toLocaleString(),
                tip: latestBlock.toLocaleString(),
              })
            : t("migration.window-next", {
                block: nextWake.boundary.toLocaleString(),
                tip: latestBlock.toLocaleString(),
              })}
        </p>
      )}

      {/* Explicit correlation disclosure at the point of the burst:
          execute_due_parts broadcasts every missed batch together. */}
      {confirmingSend && overdueCount > 0 && (
        <div className={styles.arm} role="alert">
          <span>
            {overdueCount > 1 ? t("migration.catchup-many", { n: overdueCount }) : t("migration.catchup-one")}
          </span>
          <div className={styles.armActions}>
            <Button variant="quiet" size="small" onClick={() => setConfirmingSend(false)}>
              {t("migration.not-now")}
            </Button>
            <Button variant={sendVariant} size="small" disabled={mixnetView.sendBlocked} onClick={sendNow}>
              {overdueCount > 1 ? t("migration.send-together") : t("migration.send-it")}
            </Button>
          </div>
        </div>
      )}
      {sending && (
        <p className={styles.small}>
          {sendStatus
            ? t("migration.sending-progress", { i: sendStatus.sent, n: sendStatus.total })
            : t("migration.sending")}
        </p>
      )}
      {sendError && <AlertBanner tone="danger">{t("migration.send-error", { error: sendError })}</AlertBanner>}
      {sendReport && !sendError && <p className={styles.small}>{reportText(sendReport)}</p>}

      <ul className={styles.list}>
        {batches.map((batch, i) => (
          <li key={batch.id} className={styles.row} title={hide(`${groupZats(batch.denominations)} ${currencyName}`)}>
            <div>
              <div className={styles.rowTitle}>
                {t("migration.batch", { n: i + 1 })} · {zats(batch.denominations.reduce((n, d) => n + d, 0))}
              </div>
              {batch.boundary > 0 && (
                <div className={styles.rowSub}>
                  {t("migration.batch-window", {
                    block: batch.boundary.toLocaleString(),
                    end: batch.window_end.toLocaleString(),
                  })}
                </div>
              )}
            </div>
            {badge(batch.status)}
          </li>
        ))}
      </ul>

      <p className={styles.small}>{t("migration.keep-open-note")}</p>

      {confirmingCancel && (
        <div className={styles.arm} role="alert">
          <span>{t("migration.cancel-question")}</span>
          <div className={styles.armActions}>
            <Button variant="quiet" size="small" onClick={() => setConfirmingCancel(false)}>
              {t("migration.keep")}
            </Button>
            <Button variant="danger" size="small" busy={cancelling} onClick={cancelMigration}>
              {t("migration.yes-cancel")}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
};

export default PrivateMigration;
