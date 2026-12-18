// The Mixnet Mode snapshot electron main derives from the wallet's network
// status (public/electron.js, `snapshotFor`). `mode` discriminates and each
// state carries only its own fields.

// Only `switched_off` consents to clearnet. The other four refuse a send in
// the UI, so a consumer must treat them apart.
export type RPCMixnetMode = "unattached" | "switched_off" | "bootstrapping" | "ready" | "died";

// `retrying` marks a Nym client that stalled or is reconnecting after it was
// ready, and `bootstrap_detail` then names the attempt and its cause.
export type RPCMixnetStatusType = {
  mode: RPCMixnetMode;
  bootstrap_detail?: string;
  retrying?: boolean;
};
