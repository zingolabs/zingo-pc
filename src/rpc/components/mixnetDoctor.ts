import { RPCMixnetStatusType } from "./RPCMixnetStatusType";

// What main reports for the Nym doctor (public/electron.js, `mixnet:doctor-state`).
// Everything here is read and rendered; nothing decides a route, which stays with
// mixnetPresenter and the wallet core.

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

export type DoctorTone = "ok" | "warn" | "bad" | "neutral";
// What the screen offers to do about it: a new Nym client.
export type DoctorAction = "restart";
export type DoctorVerdict = { tone: DoctorTone; headline: string; detail?: string; action?: DoctorAction };

/** The reconnect attempt and its cause, or the stall, while the Nym client is not ready. */
export function lastCause(state: DoctorState): string | null {
  const nym = state.network?.nym;
  if (nym?.state === "reconnecting") return `attempt ${nym.attempt}: ${nym.cause}`;
  if (nym?.state === "stalled") return "the Nym client stalled";
  return null;
}

/** What the screen says about the mixnet now. */
export function diagnose(state: DoctorState): DoctorVerdict {
  const cause = lastCause(state);
  switch (state.status.mode) {
    case "switched_off":
      return {
        tone: "neutral",
        headline: "Off for this session",
        detail: "Your sends travel over clearnet, so your server sees your IP.",
      };
    case "ready":
      return { tone: "ok", headline: "Connected", detail: "Your sends travel over the Nym mixnet." };
    case "bootstrapping":
      return state.status.retrying
        ? {
            tone: "warn",
            headline: "Can't reach the mixnet yet",
            detail: cause ? `Still trying (${cause}).` : "Still trying.",
            action: "restart",
          }
        : { tone: "neutral", headline: "Connecting…" };
    case "died":
      return {
        tone: "bad",
        headline: "The mixnet stopped",
        detail: "Restart it to start a new Nym client.",
        action: "restart",
      };
    default:
      return { tone: "bad", headline: "Not connected", detail: "The mixnet starts with the open wallet." };
  }
}

const stamp = (at: number) => new Date(at).toISOString();

export const journalLine = (entry: DoctorJournalEntry) =>
  `${stamp(entry.at)} ${entry.level.toUpperCase().padEnd(5)} ${entry.source}: ${entry.text}`;

/** The Nym client's state in a few words. */
export function nymLine(nym: DoctorNym | null | undefined): string {
  if (!nym) return "none";
  return nym.state === "reconnecting" ? `reconnecting (attempt ${nym.attempt}: ${nym.cause})` : nym.state;
}

// The same first line mobile's report starts with, so a support reply can key on
// it whichever app it came from. Untranslated and stable: it is meant for pasting.
export const DOCTOR_HEADLINE = "zingo mixnet doctor report";

// No keys, addresses or balances are anywhere in this: only states, times and
// errors. It is still the record of when this wallet was active, which is why it
// goes nowhere unless the user pastes it somewhere.
export function doctorReport(state: DoctorState): string {
  const verdict = diagnose(state);
  const indexer = state.network?.indexer;
  const lines = [
    `## ${DOCTOR_HEADLINE}`,
    `- taken: ${stamp(state.at)}`,
    `- verdict: ${verdict.headline}${verdict.detail ? ` — ${verdict.detail}` : ""}`,
    `- app: ${state.app} on ${state.platform}, online ${state.online}`,
    `- status: ${state.status.mode}${state.status.retrying ? " (retrying)" : ""}, intent ${state.intent}`,
    `- indexer: ${indexer ? `${indexer.label} (${indexer.severity})` : "no wallet open"}`,
    `- nym: ${nymLine(state.network?.nym)}`,
  ];
  const cause = lastCause(state);
  if (cause) lines.push(`- last cause: ${cause}`);
  lines.push("", "### journal", "```", ...state.journal.map(journalLine), "```");
  return lines.join("\n");
}
