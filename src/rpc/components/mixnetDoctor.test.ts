import { DOCTOR_HEADLINE, DoctorState, diagnose, doctorReport, lastCause } from "./mixnetDoctor";

const NOW = 1_800_000_000_000;

const state = (overrides: Partial<DoctorState> = {}): DoctorState => ({
  at: NOW,
  app: "3.1.2",
  platform: "win32 10.0 x64",
  online: true,
  intent: "on",
  status: { mode: "ready" },
  network: { indexer: { status: "Healthy", label: "healthy", severity: "ok" }, nym: { state: "ready" } },
  journal: [],
  ...overrides,
});

const reconnecting = (): DoctorState =>
  state({
    status: { mode: "bootstrapping", retrying: true, bootstrap_detail: "attempt 2: gateway closed" },
    network: {
      indexer: { status: "Healthy", label: "healthy", severity: "ok" },
      nym: { state: "reconnecting", attempt: 2, cause: "gateway closed" },
    },
  });

describe("diagnose", () => {
  it("Tests that a deliberate switch-off reads as neutral when the user turned the mixnet off.", () => {
    expect(diagnose(state({ intent: "off", status: { mode: "switched_off" } })).tone).toBe("neutral");
  });

  it("Tests that the verdict says connected when the Nym client is ready.", () => {
    expect(diagnose(state())).toMatchObject({ tone: "ok", headline: "Connected" });
  });

  it("Tests that the reconnect cause and a restart are offered when the Nym client reconnects.", () => {
    const verdict = diagnose(reconnecting());
    expect(verdict.tone).toBe("warn");
    expect(verdict.detail).toContain("attempt 2: gateway closed");
    expect(verdict.action).toBe("restart");
  });

  it("Tests that a restart is offered when the Nym client stopped.", () => {
    expect(diagnose(state({ status: { mode: "died" }, network: null })).action).toBe("restart");
  });
});

describe("lastCause", () => {
  it("Tests that no cause is named when the Nym client is ready.", () => {
    expect(lastCause(state())).toBeNull();
  });

  it("Tests that the stall is named when the Nym client stalled.", () => {
    const stalled = state({
      network: { indexer: { status: "Healthy", label: "healthy", severity: "ok" }, nym: { state: "stalled" } },
    });
    expect(lastCause(stalled)).toBe("the Nym client stalled");
  });
});

describe("doctorReport", () => {
  it("Tests that the report starts with the line a support reply keys on when it is copied.", () => {
    expect(doctorReport(state()).split("\n")[0]).toBe(`## ${DOCTOR_HEADLINE}`);
  });

  it("Tests that the report carries the verdict, the Nym state and the journal when the client reconnects.", () => {
    const report = doctorReport({
      ...reconnecting(),
      journal: [{ at: NOW, level: "warn", source: "nym", text: "ready → stalled" }],
    });
    expect(report).toContain("verdict: Can't reach the mixnet yet");
    expect(report).toContain("nym: reconnecting (attempt 2: gateway closed)");
    expect(report).toContain("ready → stalled");
  });
});
