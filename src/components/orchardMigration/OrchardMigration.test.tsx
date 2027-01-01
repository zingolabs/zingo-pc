import React from "react";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { render } from "../../test-utils";
import { InfoClass, TotalBalanceClass } from "../appstate";
import type { FfiPlan, FfiStatus } from "./privateMigrationTypes";

const mockRPC = {
  drainStatus: jest.fn(),
  fetchMigrationStatus: jest.fn(),
  planIronwoodMigration: jest.fn(),
  startIronwoodMigration: jest.fn(),
  continueNoteSplitting: jest.fn(),
  cancelIronwoodMigration: jest.fn(),
  executeDueParts: jest.fn(),
  executeDuePartsStatus: jest.fn(),
};
jest.mock("../../electronBridge");
jest.mock("../../rpc/rpc", () => ({ __esModule: true, default: mockRPC }));

const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({
  ...jest.requireActual("react-router-dom"),
  useNavigate: () => mockNavigate,
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const OrchardMigration = require("./OrchardMigration").default;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { plannedBatches } = require("./PrivateMigration");

const ZAT = 100_000_000;

const makeInfo = (ready: boolean): InfoClass =>
  Object.assign(new InfoClass(), {
    currencyName: "ZEC",
    nu63ActivationHeight: 1000,
    walletHeight: ready ? 1200 : 900,
    latestBlock: 1200,
    orchardMigratable: 2.4998,
    orchardFee: 0.0001,
    orchardDust: 0.0001,
    migrationInProgress: false,
  });

const balance = (): TotalBalanceClass => Object.assign(new TotalBalanceClass(), { confirmedOrchardBalance: 2.5 });

const PLAN: FfiPlan = {
  split_rounds: [],
  parts: Array(12).fill(ZAT / 10),
  stranded: 0,
  split_fee: 0,
  parts_fee: 60000,
  is_split: true,
  plan_hash: "ab",
};

const mixnet = (sendBlocked: boolean) => ({
  ...jest.requireActual("../../rpc/components/mixnetPresenter").UNKNOWN_MIXNET_VIEW,
  statusKey: sendBlocked ? "mixnet.status.bootstrapping" : "mixnet.status.ready",
  sendBlocked,
});

const renderWizard = ({
  ready = true,
  drain = jest.fn(),
  state,
  nymBlocked = false,
}: { ready?: boolean; drain?: jest.Mock; state?: unknown; nymBlocked?: boolean } = {}) => {
  render(<OrchardMigration drainToIronwood={drain} />, {
    contextOverrides: {
      info: makeInfo(ready),
      totalBalance: balance(),
      readOnly: false,
      mixnetView: mixnet(nymBlocked),
    },
    initialRoute: { pathname: "/migration", state },
  });
  return { drain };
};

const toStrategy = () => {
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  fireEvent.click(screen.getByRole("button", { name: "Choose strategy" }));
};

beforeEach(() => {
  jest.clearAllMocks();
  mockRPC.drainStatus.mockResolvedValue(null);
  mockRPC.fetchMigrationStatus.mockResolvedValue(null);
  mockRPC.planIronwoodMigration.mockResolvedValue(PLAN);
  mockRPC.startIronwoodMigration.mockResolvedValue("");
  mockRPC.continueNoteSplitting.mockResolvedValue({ step: null, error: "stop" });
  mockRPC.cancelIronwoodMigration.mockResolvedValue(undefined);
});

describe("OrchardMigration", () => {
  it("walks from the intro to the strategies, Migrate now first", () => {
    renderWizard();

    expect(screen.getByText("Meet Ironwood")).toBeInTheDocument();
    toStrategy();

    expect(screen.getByText("Migration Strategy")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Migrate now/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("button", { name: "Review plan" })).toBeInTheDocument();
  });

  it("leaves without migrating when the user chooses not to", () => {
    renderWizard();
    toStrategy();

    fireEvent.click(screen.getByRole("radio", { name: /Do not migrate/ }));
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));

    expect(mockNavigate).toHaveBeenCalledWith("/dashboard", expect.anything());
  });

  it("migrates now and lists what it moved and the transactions it made", async () => {
    const drain = jest.fn().mockResolvedValue({
      result: { migrated: 2.4998 * ZAT, fee: 10000, residual: 0, txids: ["a".repeat(64), "b".repeat(64)] },
      error: "",
    });
    renderWizard({ drain });
    toStrategy();
    fireEvent.click(screen.getByRole("button", { name: "Review plan" }));

    expect(screen.getByText("Confirm immediate migration")).toBeInTheDocument();
    expect(screen.getByText("2.4998 ZEC")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Migrate now" }));

    expect(await screen.findByText("All eligible Orchard funds moved to Ironwood")).toBeInTheDocument();
    expect(drain).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Transactions created: 2")).toBeInTheDocument();
    expect(screen.getByText("TXID #2")).toBeInTheDocument();
  });

  it("says why a migration failed and tries again only when asked", async () => {
    const drain = jest.fn().mockResolvedValue({ result: null, error: "server timeout" });
    renderWizard({ drain });
    toStrategy();
    fireEvent.click(screen.getByRole("button", { name: "Review plan" }));
    fireEvent.click(screen.getByRole("button", { name: "Migrate now" }));

    expect(await screen.findByText("server timeout")).toBeInTheDocument();
    expect(drain).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(drain).toHaveBeenCalledTimes(2));
  });

  // Before NU6.3 nothing can be sent: the wizard only shows how it would go.
  it("only simulates before Ironwood activates", () => {
    renderWizard({ ready: false });

    expect(screen.getByText(/Simulation mode ON/)).toBeInTheDocument();
    toStrategy();
    fireEvent.click(screen.getByRole("button", { name: "Review plan" }));

    expect(screen.getByText("Confirm immediate migration (Simulation)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Migrate now" })).toBeDisabled();
  });

  // Its transactions travel over Nym: they wait for it, as a send does.
  it("does not migrate while the mixnet is still connecting", () => {
    renderWizard({ nymBlocked: true });
    toStrategy();
    fireEvent.click(screen.getByRole("button", { name: "Review plan" }));

    expect(screen.getByText("Waiting for mixnet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Migrate now" })).toBeDisabled();
  });

  it("starts the private plan at the pace chosen", async () => {
    renderWizard();
    toStrategy();
    fireEvent.click(screen.getByRole("radio", { name: /Private scheduled/ }));
    fireEvent.click(screen.getByRole("button", { name: "Review plan" }));

    // 12 parts: balanced puts 2 in each window, slow 1.
    expect(await screen.findByText("6 batches · 12 parts")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Slow" }));
    expect(screen.getByText("12 batches · 12 parts")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Start split phase" }));
    await waitFor(() => expect(mockRPC.startIronwoodMigration).toHaveBeenCalledWith("ab", 1));
  });
});

describe("the private schedule", () => {
  const status = (batches: FfiStatus["batches"]): FfiStatus => ({
    in_progress: true,
    orchard_confirmed_spendable: ZAT,
    phase: { kind: "parts_scheduled" },
    parts_total: batches.length,
    parts_confirmed: 0,
    value_total: 2 * ZAT,
    value_migrated: 0,
    per_bucket: 4,
    batches,
    next_wakes: [],
  });
  const batch = (id: number, s: FfiStatus["batches"][number]["status"]) => ({
    id,
    bucket_index: id,
    boundary: 1000 + id * 100,
    window_end: 1050 + id * 100,
    denominations: [ZAT / 2],
    status: s,
  });

  // An open window sends by itself; only a missed one waits for the user, and
  // sending it says first what it costs.
  it("asks before catching up a missed batch, and leaves an open one to itself", async () => {
    mockRPC.fetchMigrationStatus.mockResolvedValue(status([batch(1, "open"), batch(2, "overdue")]));
    mockRPC.executeDueParts.mockResolvedValue({ report: { outcomes: [], halted: null }, error: "" });
    mockRPC.executeDuePartsStatus.mockResolvedValue(null);
    renderWizard({ state: { resume: true } });

    expect(await screen.findByText("Private migration schedule")).toBeInTheDocument();
    expect(screen.getByText("Open")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Overdue · Send" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/broadcasts the missed batch now/);
    expect(mockRPC.executeDueParts).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Send it now" }));
    await waitFor(() => expect(mockRPC.executeDueParts).toHaveBeenCalledTimes(1));
  });

  it("cancels the schedule only once confirmed", async () => {
    mockRPC.fetchMigrationStatus.mockResolvedValue(status([batch(1, "scheduled")]));
    renderWizard({ state: { resume: true } });

    fireEvent.click(await screen.findByRole("button", { name: "Cancel schedule" }));
    expect(mockRPC.cancelIronwoodMigration).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Yes, cancel" }));
    await waitFor(() => expect(mockRPC.cancelIronwoodMigration).toHaveBeenCalledTimes(1));
  });
});

describe("plannedBatches", () => {
  it("follows zingolib's parts per window", () => {
    expect(plannedBatches(0, 4)).toBe(0);
    expect(plannedBatches(5, 8)).toBe(5);
    expect(plannedBatches(12, 8)).toBe(6);
    expect(plannedBatches(12, 1)).toBe(12);
    expect(plannedBatches(60, 8)).toBe(8);
    expect(plannedBatches(60, 4)).toBe(15);
  });
});
