import { RPCMixnetStatusType } from "./RPCMixnetStatusType";

// What main reports for the Nym doctor (public/electron.js, `mixnet:doctor-state`).
// Everything here is read and rendered; nothing decides a route, which stays with
// mixnetPresenter and the wallet core. Verdict, steps and report follow mobile's
// Mixnet Doctor, so both apps say the same thing about the same state.

export type DoctorJournalEntry = {
  at: number;
  level: "info" | "warn" | "error";
  source: string;
  text: string;
};

// The wallet's Nym client, as native `network_status` reports it.
export type DoctorNym =
  | { state: "starting" | "ready" | "stalled" | "stopped" }
  | { state: "reconnecting"; attempt: number; cause: string };

// The open wallet's network status, null with no wallet open or offline.
export type DoctorNetwork = {
  indexer: { status: string; label: string; severity: string };
  nym: DoctorNym | null;
};

export type DoctorState = {
  at: number;
  app: string;
  platform: string;
  online: boolean;
  intent: "on" | "off";
  status: RPCMixnetStatusType;
  network: DoctorNetwork | null;
  journal: DoctorJournalEntry[];
};

// The selected server asked directly, with no tunnel: what tells a dead server
// from a dead mixnet. It leaves from the real IP, so it runs only when asked.
export type DoctorDirect =
  | { kind: "not-run" }
  | { kind: "failed"; cause: string }
  | { kind: "answered"; chainName: string; blockHeight: number; latencyMs: number };

export const NOT_RUN: DoctorDirect = { kind: "not-run" };

export type DoctorRun = {
  serverUri: string;
  chainName: string;
  state: DoctorState;
  direct: DoctorDirect;
};

export type DoctorTone = "ok" | "warn" | "bad" | "neutral";
export type DoctorAction = "none" | "server" | "restart";
export type DoctorVerdict = { tone: DoctorTone; headline: string; detail: string; action: DoctorAction };

export type DoctorStepState = "ok" | "fail" | "running" | "unchecked";
export type DoctorStep = { label: string; state: DoctorStepState };

const LOSS_WINDOW_MS = 10 * 60 * 1000;
const KEEPS_FAILING_LOSSES = 3;

const RUN_TO_CHECK = "Run diagnostics to check your server.";
const SERVER_FINE = "Your server answers directly, so the fault is on the way through Nym.";

/** The reconnects and stalls the journal holds from the last ten minutes. */
export function recentLosses(state: DoctorState): number {
  return state.journal.filter(
    (entry) => entry.source === "nym" && entry.level === "warn" && state.at - entry.at <= LOSS_WINDOW_MS,
  ).length;
}

/** The reconnect attempt and its cause, or the stall, while the Nym client is not ready. */
export function lastCause(state: DoctorState): string | null {
  const nym = state.network?.nym;
  if (nym?.state === "reconnecting") return `attempt ${nym.attempt}: ${nym.cause}`;
  if (nym?.state === "stalled") return "the Nym client stalled";
  return null;
}

/** The indicator mobile reads from the same `network_status`. */
export function indicator(state: DoctorState): "bootstrapping" | "ready" | "off" | "died" {
  if (state.status.mode === "switched_off") return "off";
  const nym = state.network?.nym;
  if (nym?.state === "ready") return "ready";
  if (nym?.state === "stopped") return "died";
  return "bootstrapping";
}

const directFailed = (direct: DoctorDirect) => direct.kind === "failed";

/** What the state adds up to and what to do about it. */
export function diagnose(state: DoctorState, direct: DoctorDirect = NOT_RUN): DoctorVerdict {
  if (state.status.mode === "switched_off") {
    return {
      tone: "neutral",
      headline: "Off for this session",
      detail: "Your sends travel over clearnet, so your server sees your IP.",
      action: "none",
    };
  }
  if (state.status.mode === "unattached") {
    return {
      tone: "bad",
      headline: "Not connected",
      detail: "The mixnet starts with the open wallet.",
      action: "none",
    };
  }
  const ready = indicator(state) === "ready";
  const attachInFlight = state.status.mode === "bootstrapping";
  if (ready) {
    if (directFailed(direct)) {
      return {
        tone: "warn",
        headline: "Your server isn't answering",
        detail:
          "Sends go through the mixnet, but syncing goes direct and won't work. Something may be blocking this server.",
        action: "server",
      };
    }
    return {
      tone: "ok",
      headline: "Connected",
      detail:
        recentLosses(state) > 0
          ? "The wallet reports a working route through the mixnet. It disconnected recently."
          : "The wallet reports a working route through the mixnet.",
      action: "none",
    };
  }
  if (directFailed(direct)) {
    return {
      tone: "bad",
      headline: "Your server isn't answering",
      detail:
        "The wallet checks the mixnet against your server, so it can't come up without it. It could also be your connection.",
      action: "server",
    };
  }
  if (recentLosses(state) >= KEEPS_FAILING_LOSSES) {
    return {
      tone: "bad",
      headline: "The mixnet keeps disconnecting",
      detail: direct.kind === "not-run" ? RUN_TO_CHECK : SERVER_FINE,
      action: attachInFlight ? "none" : "restart",
    };
  }
  if (attachInFlight) {
    return {
      tone: "neutral",
      headline: "Connecting…",
      detail: "The app is still connecting to the mixnet.",
      action: "none",
    };
  }
  return {
    tone: "bad",
    headline: "The connection to the mixnet was lost",
    detail: direct.kind === "not-run" ? RUN_TO_CHECK : SERVER_FINE,
    action: "restart",
  };
}

/** The server first, then the mixnet that rests on it. */
export function doctorSteps(state: DoctorState, direct: DoctorDirect, running: boolean): DoctorStep[] {
  const server: DoctorStepState = running
    ? "running"
    : direct.kind === "not-run"
      ? "unchecked"
      : directFailed(direct)
        ? "fail"
        : "ok";
  const mixnet: DoctorStepState =
    indicator(state) === "ready"
      ? "ok"
      : directFailed(direct)
        ? "unchecked"
        : state.status.mode === "bootstrapping"
          ? "running"
          : "fail";
  return [
    { label: "Your server", state: server },
    { label: "Mixnet", state: mixnet },
  ];
}

function directText(direct: DoctorDirect): string {
  switch (direct.kind) {
    case "not-run":
      return "not run";
    case "failed":
      return `failed: ${direct.cause}`;
    case "answered":
      return `${direct.chainName} at height ${direct.blockHeight}, ${direct.latencyMs} ms`;
  }
}

export type DoctorRow = { label: string; value: string };

/** The run as labelled rows for the details list, one value per row. */
export function doctorRows(run: DoctorRun): DoctorRow[] {
  const cause = lastCause(run.state);
  const indexer = run.state.network?.indexer;
  return [
    { label: "Server", value: run.serverUri },
    { label: "Chain", value: run.chainName },
    { label: "Indicator", value: indicator(run.state) },
    ...(cause ? [{ label: "Detail", value: cause }] : []),
    ...(indexer ? [{ label: "Indexer", value: indexer.label }] : []),
    { label: "Direct to server", value: directText(run.direct) },
    { label: "App", value: `${run.state.app} on ${run.state.platform}` },
  ];
}

const stamp = (at: number) => new Date(at).toISOString();

export const journalLine = (entry: DoctorJournalEntry) => `${stamp(entry.at)} ${entry.source}: ${entry.text}`;

// The same first line mobile's report starts with, so a support reply can key on
// it whichever app it came from. Untranslated and stable: it is meant for pasting.
export const DOCTOR_HEADLINE = "zingo mixnet doctor report";

// States, servers, times and errors only, never keys, addresses or balances. It
// is still the record of when this wallet was active, which is why it goes
// nowhere unless the user pastes it somewhere.
export function doctorReport(run: DoctorRun): string {
  const cause = lastCause(run.state);
  const indexer = run.state.network?.indexer;
  const status = [
    `indicator ${indicator(run.state)}`,
    ...(cause ? [`"${cause}"`] : []),
    ...(indexer ? [`indexer ${indexer.label}`] : []),
  ].join(", ");
  return [
    `## ${DOCTOR_HEADLINE}`,
    `- taken: ${stamp(run.state.at)}`,
    `- app: ${run.state.app} on ${run.state.platform}, online ${run.state.online}`,
    `- server: ${run.serverUri}`,
    `- chain: ${run.chainName}`,
    `- status: ${status}`,
    `- direct to server: ${directText(run.direct)}`,
    "",
    "### journal",
    "```",
    ...run.state.journal.map(journalLine),
    "```",
  ].join("\n");
}
