import { RPCMixnetStatusType } from "./RPCMixnetStatusType";

// What the user can do about the current mixnet state: nothing, wait for the
// bootstrap, or re-enable a lost or disabled transport.
export type MixnetRecoveryAction = "none" | "wait" | "reenable";

// The screen-facing projection of Mixnet Mode. `statusKey` is a stable token
// (never display text); `narration` is the live bootstrap line when one
// exists; `sendBlocked` is the fail-closed verdict a send screen must respect,
// true in every state except `ready` and the deliberate `switched_off`;
// `recovery` is the user's next move.
export type MixnetView = {
  readonly statusKey: string;
  readonly narration: string | null;
  readonly sendBlocked: boolean;
  readonly recovery: MixnetRecoveryAction;
};

// The fail-closed view for when the status read itself fails (an uninitialized
// client, a native throw). An unknowable transport is never consented
// clearnet, so sends stay blocked and the user's move is to re-enable.
export const UNKNOWN_MIXNET_VIEW: MixnetView = {
  statusKey: "mixnet.status.unknown",
  narration: null,
  sendBlocked: true,
  recovery: "reenable",
};

// Projects main's snapshot to the screen view. Pure: the fail-closed invariant
// lives here. Only `ready` and the
// deliberate per-session `switched_off` leave sends unblocked; `unattached`,
// `bootstrapping`, and `died` all refuse, because absence or loss of the
// transport is never consent to clearnet.
export function deriveMixnetView(status: RPCMixnetStatusType): MixnetView {
  switch (status.mode) {
    case "unattached":
      return {
        statusKey: "mixnet.status.unattached",
        narration: null,
        sendBlocked: true,
        recovery: "reenable",
      };
    case "switched_off":
      return {
        statusKey: "mixnet.status.off",
        narration: null,
        sendBlocked: false,
        recovery: "reenable",
      };
    case "bootstrapping":
      return {
        // A first start is connecting. A stalled or reconnecting client is a
        // mixnet that cannot be reached and keeps being tried.
        statusKey: status.retrying ? "mixnet.status.retrying" : "mixnet.status.bootstrapping",
        narration: status.bootstrap_detail || null,
        sendBlocked: true,
        recovery: "wait",
      };
    case "ready":
      return {
        statusKey: "mixnet.status.ready",
        narration: null,
        sendBlocked: false,
        recovery: "none",
      };
    case "died":
      return {
        statusKey: "mixnet.status.died",
        narration: null,
        sendBlocked: true,
        recovery: "reenable",
      };
  }
}

/**
 * How the next send will travel, said plainly before the user commits to it.
 *
 * There are two working routes. zingolib sends over its Nym client when the
 * mixnet is on, and straight to the configured indexer when the user has
 * switched it off for the session: the opt-out costs privacy, not the ability
 * to send. The send screens wait in the states nobody consented to
 * (bootstrapping, unattached, died).
 *
 * Stated for every state, including the good ones: a route that is only ever
 * mentioned when something is wrong teaches the user nothing about the route.
 */
// One wording for every screen that transmits — send, swap and shield. A
// shield ends in `transmit_transactions` under the same route policy as a
// send, so it waits for the same transport, and a user reading two screens
// should not have to work out whether two sentences mean the same thing.
export function describeSendRoute(view: MixnetView): string {
  switch (view.statusKey) {
    case "mixnet.status.ready":
      return "This send will travel over the Nym mixnet.";
    case "mixnet.status.off":
      return "This send will travel over clearnet — the Nym mixnet is off for this session.";
    case "mixnet.status.bootstrapping":
      return `Sending waits for the Nym mixnet to finish connecting${view.narration ? ` (${view.narration})` : ""}.`;
    case "mixnet.status.retrying":
      return "Sending waits for the Nym mixnet, which cannot be reached right now and keeps being retried. Switch it off to send over clearnet.";
    default:
      return "Sending waits for the Nym mixnet. Re-enable it from Settings, or switch it off to send over clearnet.";
  }
}
