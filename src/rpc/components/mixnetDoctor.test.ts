import {
  DOCTOR_HEADLINE,
  DoctorDirect,
  DoctorState,
  NOT_RUN,
  diagnose,
  directOf,
  doctorReport,
  doctorRows,
  doctorSteps,
  lastCause,
  recentLosses,
} from "./mixnetDoctor";

const NOW = 1_800_000_000_000;
const INDEXER = { status: "Healthy", label: "healthy", severity: "ok" };

const state = (overrides: Partial<DoctorState> = {}): DoctorState => ({
  at: NOW,
  app: "3.1.2",
  platform: "win32 10.0 x64",
  online: true,
  status: { mode: "ready" },
  network: { indexer: INDEXER, nym: { state: "ready" } },
  journal: [],
  ...overrides,
});

const reconnecting = (): DoctorState =>
  state({
    status: { mode: "bootstrapping", retrying: true, bootstrap_detail: "attempt 2: gateway closed" },
    network: { indexer: INDEXER, nym: { state: "reconnecting", attempt: 2, cause: "gateway closed" } },
  });

const stopped = (): DoctorState =>
  state({ status: { mode: "died" }, network: { indexer: INDEXER, nym: { state: "stopped" } } });

const losses = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    at: NOW - i * 1000,
    level: "warn" as const,
    source: "nym",
    text: "lost",
  }));

const silent: DoctorDirect = { kind: "failed", cause: "connection refused" };
const answered: DoctorDirect = { kind: "answered", chainName: "main", blockHeight: 3_700_000, latencyMs: 120 };

describe("directOf", () => {
  const target = { host: "zec.rocks", port: 443, resolved: ["203.0.113.7"], literal: false };

  it("Tests that the direct answer carries the probe's own latency when the server is verified.", () => {
    expect(
      directOf({
        ok: true,
        value: {
          ...target,
          outcome: "verified",
          latencyMs: 120,
          chainName: "main",
          blockHeight: 3_700_000,
          details: "",
        },
      }),
    ).toEqual(answered);
  });

  it("Tests that the cause names the stage when the probe stops before an answer.", () => {
    const cause = (value: Parameters<typeof directOf>[0]) => {
      const direct = directOf(value);
      return direct.kind === "failed" ? direct.cause : direct.kind;
    };
    expect(
      cause({ ok: true, value: { outcome: "unresolved", host: "zec.rocks", port: 443, cause: "no such host" } }),
    ).toBe("zec.rocks:443 did not resolve: no such host");
    expect(cause({ ok: true, value: { ...target, outcome: "unreachable", cause: "connection refused" } })).toBe(
      "zec.rocks:443 unreachable: connection refused",
    );
    expect(cause({ ok: true, value: { ...target, outcome: "noAnswer", afterSeconds: 10 } })).toBe(
      "zec.rocks:443 gave no answer in 10 s",
    );
    expect(cause({ ok: true, value: { ...target, outcome: "refused", cause: "unimplemented" } })).toBe(
      "zec.rocks:443 refused: unimplemented",
    );
    expect(cause({ ok: false, error: { code: "InvalidInput", message: "the server address has no host" } })).toBe(
      "the server address has no host",
    );
  });
});

describe("diagnose", () => {
  it("Tests that the verdict says connected when the Nym client is ready.", () => {
    expect(diagnose(state())).toMatchObject({ tone: "ok", headlineKey: "connected", action: "none" });
  });

  it("Tests that a ready verdict mentions the recent disconnect when the journal holds a loss.", () => {
    expect(diagnose(state({ journal: losses(1) })).detailKey).toBe("connected-losses");
  });

  it("Tests that the verdict says connecting when the Nym client reconnects for the first times.", () => {
    expect(diagnose(reconnecting())).toMatchObject({ tone: "neutral", headlineKey: "connecting", action: "none" });
  });

  it("Tests that the verdict says the mixnet keeps disconnecting when the journal holds three losses.", () => {
    expect(diagnose({ ...reconnecting(), journal: losses(3) })).toMatchObject({
      tone: "bad",
      headlineKey: "keeps-failing",
      action: "none",
    });
  });

  it("Tests that a restart is offered when the Nym client stopped.", () => {
    expect(diagnose(stopped())).toMatchObject({ tone: "bad", action: "restart" });
  });

  it("Tests that the server is blamed with a server choice when it does not answer directly.", () => {
    expect(diagnose(stopped(), silent)).toMatchObject({ headlineKey: "server-silent", action: "server" });
    expect(diagnose(state(), silent)).toMatchObject({ tone: "warn", action: "server" });
  });

  it("Tests that the fault is placed on the way through Nym when the server answers directly.", () => {
    expect(diagnose(stopped(), answered).detailKey).toBe("server-fine");
  });
});

describe("doctorSteps", () => {
  it("Tests that the mixnet step reads not checked when the server failed directly.", () => {
    expect(doctorSteps(stopped(), silent, false)).toEqual([
      { labelKey: "step-server", state: "fail" },
      { labelKey: "step-mixnet", state: "unchecked" },
    ]);
  });

  it("Tests that the server step reads running when diagnostics are in flight.", () => {
    expect(doctorSteps(state(), NOT_RUN, true)[0].state).toBe("running");
  });
});

describe("recentLosses", () => {
  it("Tests that a loss older than ten minutes is left out when the journal is counted.", () => {
    const old = { at: NOW - 11 * 60 * 1000, level: "warn" as const, source: "nym", text: "lost" };
    expect(recentLosses(state({ journal: [old, ...losses(2)] }))).toBe(2);
  });
});

describe("lastCause", () => {
  it("Tests that no cause is named when the Nym client is ready.", () => {
    expect(lastCause(state())).toBeNull();
  });

  it("Tests that the stall is named when the Nym client stalled.", () => {
    expect(lastCause(state({ network: { indexer: INDEXER, nym: { state: "stalled" } } }))).toBe(
      "the Nym client stalled",
    );
  });
});

describe("doctorReport", () => {
  const run = (s: DoctorState, direct: DoctorDirect = NOT_RUN) => ({
    serverUri: "https://zec.rocks:443",
    chainName: "main",
    state: s,
    direct,
  });

  it("Tests that the report starts with the line a support reply keys on when it is copied.", () => {
    expect(doctorReport(run(state())).split("\n")[0]).toBe(`## ${DOCTOR_HEADLINE}`);
  });

  it("Tests that the report carries the server, the status, the direct answer and the journal when the client reconnects.", () => {
    const report = doctorReport(
      run(
        { ...reconnecting(), journal: [{ at: NOW, level: "warn", source: "nym", text: "ready → stalled" }] },
        answered,
      ),
    );
    expect(report).toContain("- server: https://zec.rocks:443");
    expect(report).toContain('- status: indicator bootstrapping, "attempt 2: gateway closed", indexer healthy');
    expect(report).toContain("- direct to server: main at height 3700000, 120 ms");
    expect(report).toContain("nym: ready → stalled");
  });

  it("Tests that the rows name the direct failure when the server did not answer.", () => {
    expect(doctorRows(run(stopped(), silent))).toContainEqual({
      label: "Direct to server",
      value: "failed: connection refused",
    });
  });
});
