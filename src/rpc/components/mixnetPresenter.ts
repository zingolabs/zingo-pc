import { RPCMixnetStatusType } from "./RPCMixnetStatusType";

// The screen-facing projection of Mixnet Mode. `statusKey` is a stable token
// (never display text); `narration` is the live bootstrap line when one
// exists; `sendBlocked` is the verdict a send screen must respect: zingolib
// sends only over the mixnet, so everything but `ready` waits.
export type MixnetView = {
  readonly statusKey: string;
  readonly narration: string | null;
  readonly sendBlocked: boolean;
};

// The view for when the status read itself fails (an uninitialized client, a
// native throw): sends wait.
export const UNKNOWN_MIXNET_VIEW: MixnetView = {
  statusKey: "mixnet.status.unknown",
  narration: null,
  sendBlocked: true,
};

// The view of a wallet the user took Offline: no server, so nothing is sent.
export const OFFLINE_MIXNET_VIEW: MixnetView = {
  statusKey: "mixnet.status.off",
  narration: null,
  sendBlocked: true,
};

// Projects main's snapshot to the screen view. Pure.
export function deriveMixnetView(status: RPCMixnetStatusType): MixnetView {
  switch (status.mode) {
    case "unattached":
      return { statusKey: "mixnet.status.unattached", narration: null, sendBlocked: true };
    case "bootstrapping":
      return {
        // A first start is connecting. A stalled or reconnecting client is a
        // mixnet that cannot be reached and keeps being tried.
        statusKey: status.retrying ? "mixnet.status.retrying" : "mixnet.status.bootstrapping",
        narration: status.bootstrap_detail || null,
        sendBlocked: true,
      };
    case "ready":
      return { statusKey: "mixnet.status.ready", narration: null, sendBlocked: false };
    case "died":
      return { statusKey: "mixnet.status.died", narration: null, sendBlocked: true };
  }
}

/**
 * How the next send will travel, said plainly before the user commits to it:
 * over the Nym mixnet, or waiting for it. Stated for every state, including
 * the good one: a route only mentioned when something is wrong teaches the
 * user nothing about the route.
 */
// One wording for every screen that transmits — send, swap and shield.
export function describeSendRoute(view: MixnetView): string {
  switch (view.statusKey) {
    case "mixnet.status.ready":
      return "This send will travel over the Nym mixnet.";
    case "mixnet.status.bootstrapping":
      return `Sending waits for the Nym mixnet to finish connecting${view.narration ? ` (${view.narration})` : ""}.`;
    case "mixnet.status.retrying":
      return "Sending waits for the Nym mixnet, which cannot be reached right now and keeps being retried.";
    case "mixnet.status.off":
      return "Zingo is offline. Sending needs a server.";
    default:
      return "Sending waits for the Nym mixnet. The Nym Doctor can restart it.";
  }
}
