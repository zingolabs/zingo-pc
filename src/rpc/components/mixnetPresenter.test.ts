import { deriveMixnetView, UNKNOWN_MIXNET_VIEW, MixnetView, describeSendRoute } from "./mixnetPresenter";
import { RPCMixnetStatusType } from "./RPCMixnetStatusType";

describe("deriveMixnetView", () => {
  it("projects each of the five states to its screen view", () => {
    const cases: [RPCMixnetStatusType, MixnetView][] = [
      [
        { mode: "unattached" },
        {
          statusKey: "mixnet.status.unattached",
          narration: null,
          sendBlocked: true,
          recovery: "reenable",
        },
      ],
      [
        { mode: "switched_off" },
        {
          statusKey: "mixnet.status.off",
          narration: null,
          sendBlocked: false,
          recovery: "reenable",
        },
      ],
      [
        { mode: "bootstrapping", bootstrap_detail: "connecting to gateway" },
        {
          statusKey: "mixnet.status.bootstrapping",
          narration: "connecting to gateway",
          sendBlocked: true,
          recovery: "wait",
        },
      ],
      [
        { mode: "ready" },
        {
          statusKey: "mixnet.status.ready",
          narration: null,
          sendBlocked: false,
          recovery: "none",
        },
      ],
      [
        { mode: "died" },
        {
          statusKey: "mixnet.status.died",
          narration: null,
          sendBlocked: true,
          recovery: "reenable",
        },
      ],
    ];

    for (const [status, view] of cases) {
      expect(deriveMixnetView(status)).toEqual(view);
    }
  });

  it("blocks sending in every state except ready and switched_off (fail-closed)", () => {
    const modes: RPCMixnetStatusType["mode"][] = ["unattached", "switched_off", "bootstrapping", "ready", "died"];
    const unblocked = modes.filter((mode) => !deriveMixnetView({ mode }).sendBlocked);
    expect(unblocked).toEqual(["switched_off", "ready"]);
  });

  it("drops an empty bootstrap narration to null", () => {
    expect(deriveMixnetView({ mode: "bootstrapping", bootstrap_detail: "" }).narration).toBeNull();
  });

  it("keeps sends blocked on an unknown (failed) read", () => {
    expect(UNKNOWN_MIXNET_VIEW.sendBlocked).toBe(true);
  });
});

describe("describeSendRoute", () => {
  // Two of the five states are working routes, not failures: a ready mixnet and
  // a deliberate opt-out both send, one privately and one over clearnet.
  it("names the route when the mixnet carries the send", () => {
    expect(describeSendRoute(deriveMixnetView({ mode: "ready" }))).toMatch(/over the Nym mixnet/);
  });

  it("names clearnet when the user switched the mixnet off", () => {
    const text = describeSendRoute(deriveMixnetView({ mode: "switched_off" }));
    expect(text).toMatch(/over clearnet/);
    expect(text).not.toMatch(/waits/);
  });

  it("says what is being waited for while bootstrapping, narration included", () => {
    const text = describeSendRoute(deriveMixnetView({ mode: "bootstrapping", bootstrap_detail: "3 of 5 hops" }));
    expect(text).toMatch(/waits/);
    expect(text).toMatch(/3 of 5 hops/);
  });

  it("offers the way out in the states nobody consented to", () => {
    for (const mode of ["unattached", "died"] as const) {
      expect(describeSendRoute(deriveMixnetView({ mode }))).toMatch(/switch it off to send over clearnet/);
    }
  });

  it("says something for every state, so the route is never a mystery", () => {
    const modes: RPCMixnetStatusType["mode"][] = ["unattached", "switched_off", "bootstrapping", "ready", "died"];
    for (const mode of modes) {
      expect(describeSendRoute(deriveMixnetView({ mode })).length).toBeGreaterThan(0);
    }
  });
});

// Main marks a Nym client that stalled or is reconnecting, and that one says
// what it is.
describe("a bootstrap that follows a lost transport", () => {
  it("is its own state, not another first attempt", () => {
    const first = deriveMixnetView({ mode: "bootstrapping" });
    const again = deriveMixnetView({ mode: "bootstrapping", retrying: true });

    expect(first.statusKey).toBe("mixnet.status.bootstrapping");
    expect(again.statusKey).toBe("mixnet.status.retrying");
  });

  it("still refuses a send, and still keeps its narration", () => {
    const view = deriveMixnetView({ mode: "bootstrapping", retrying: true, bootstrap_detail: "3 of 5 hops" });

    expect(view.sendBlocked).toBe(true);
    expect(view.narration).toBe("3 of 5 hops");
    expect(view.recovery).toBe("wait");
  });

  it("says the mixnet cannot be reached, and how to send anyway", () => {
    const text = describeSendRoute(deriveMixnetView({ mode: "bootstrapping", retrying: true }));

    expect(text).toMatch(/cannot be reached/);
    expect(text).toMatch(/switch it off to send over clearnet/i);
  });
});
