import { deriveMixnetView, UNKNOWN_MIXNET_VIEW, MixnetView, describeSendRoute } from "./mixnetPresenter";
import { RPCMixnetStatusType } from "./RPCMixnetStatusType";

describe("deriveMixnetView", () => {
  it("projects each of the four states to its screen view", () => {
    const cases: [RPCMixnetStatusType, MixnetView][] = [
      [{ mode: "unattached" }, { statusKey: "mixnet.status.unattached", narration: null, sendBlocked: true }],
      [
        { mode: "bootstrapping", bootstrap_detail: "connecting to gateway" },
        { statusKey: "mixnet.status.bootstrapping", narration: "connecting to gateway", sendBlocked: true },
      ],
      [{ mode: "ready" }, { statusKey: "mixnet.status.ready", narration: null, sendBlocked: false }],
      [{ mode: "died" }, { statusKey: "mixnet.status.died", narration: null, sendBlocked: true }],
    ];

    for (const [status, view] of cases) {
      expect(deriveMixnetView(status)).toEqual(view);
    }
  });

  it("blocks sending in every state except ready (fail-closed)", () => {
    const modes: RPCMixnetStatusType["mode"][] = ["unattached", "bootstrapping", "ready", "died"];
    const unblocked = modes.filter((mode) => !deriveMixnetView({ mode }).sendBlocked);
    expect(unblocked).toEqual(["ready"]);
  });

  it("drops an empty bootstrap narration to null", () => {
    expect(deriveMixnetView({ mode: "bootstrapping", bootstrap_detail: "" }).narration).toBeNull();
  });

  it("keeps sends blocked on an unknown (failed) read", () => {
    expect(UNKNOWN_MIXNET_VIEW.sendBlocked).toBe(true);
  });
});

describe("describeSendRoute", () => {
  it("names the route when the mixnet carries the send", () => {
    expect(describeSendRoute(deriveMixnetView({ mode: "ready" }))).toMatch(/over the Nym mixnet/);
  });

  it("says what is being waited for while bootstrapping, narration included", () => {
    const text = describeSendRoute(deriveMixnetView({ mode: "bootstrapping", bootstrap_detail: "3 of 5 hops" }));
    expect(text).toMatch(/waits/);
    expect(text).toMatch(/3 of 5 hops/);
  });

  it("points to the Nym Doctor and never to clearnet when the mixnet is down", () => {
    for (const mode of ["unattached", "died"] as const) {
      const text = describeSendRoute(deriveMixnetView({ mode }));
      expect(text).toMatch(/Nym Doctor/);
      expect(text).not.toMatch(/clearnet/);
    }
  });

  it("says something for every state, so the route is never a mystery", () => {
    const modes: RPCMixnetStatusType["mode"][] = ["unattached", "bootstrapping", "ready", "died"];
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
  });

  it("says the mixnet cannot be reached", () => {
    const text = describeSendRoute(deriveMixnetView({ mode: "bootstrapping", retrying: true }));

    expect(text).toMatch(/cannot be reached/);
    expect(text).not.toMatch(/clearnet/);
  });
});
