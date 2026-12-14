import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import { render } from "../../test-utils";
import { clipboard } from "../../electronBridge";
import routes from "../../constants/routes.json";
import {
  CreationTypeEnum,
  PerformanceLevelEnum,
  ServerChainNameEnum,
  ServerSelectionEnum,
  WalletType,
} from "../appstate";
import StartupView, { startupStepOf } from "./StartupView";

jest.mock("../../electronBridge");

const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({
  ...jest.requireActual("react-router-dom"),
  useNavigate: () => mockNavigate,
}));

const wallet: WalletType = {
  id: 4,
  fileName: "savings.dat",
  alias: "Savings",
  creationType: CreationTypeEnum.Seed,
  uri: "https://zec.rocks:443",
  chain_name: ServerChainNameEnum.mainChainName,
  selection: ServerSelectionEnum.list,
  performanceLevel: PerformanceLevelEnum.High,
};

beforeEach(() => mockNavigate.mockReset());

describe("StartupView", () => {
  it("Tests that each recorded step maps to a listed one", () => {
    expect(startupStepOf("starting")).toBe("config");
    expect(startupStepOf("selecting server")).toBe("config");
    expect(startupStepOf("opening wallet")).toBe("file");
    expect(startupStepOf("reading wallet keys")).toBe("keys");
    expect(startupStepOf("connecting to server")).toBe("server");
    expect(startupStepOf("starting sync")).toBe("sync");
  });

  it("Tests that loading shows the wallet and marks the steps up to the current one", () => {
    render(<StartupView kind="loading" wallet={wallet} step="reading wallet keys" stalled={false} />);
    expect(screen.getByText("Starting Zingo PC")).toBeInTheDocument();
    expect(screen.getByText("Savings")).toBeInTheDocument();
    expect(screen.getByText(/savings\.dat/)).toBeInTheDocument();
    const steps = screen.getAllByRole("listitem");
    expect(steps[1]).not.toHaveAttribute("aria-current");
    expect(steps[2]).toHaveTextContent("Loading keys");
    expect(steps[2]).toHaveAttribute("aria-current", "step");
    expect(screen.getByText("Connecting to lightwalletd (zec.rocks:443)")).toBeInTheDocument();
    expect(screen.queryByText("Taking longer than expected.")).not.toBeInTheDocument();
  });

  it("Tests that a stalled step is named in the notice", () => {
    render(<StartupView kind="loading" wallet={wallet} step="connecting to server" stalled />);
    expect(screen.getByText("Taking longer than expected.")).toBeInTheDocument();
    expect(screen.getByText(/Currently waiting on: Connecting to lightwalletd \(zec\.rocks:443\)/)).toBeInTheDocument();
  });

  it("Tests that the fatal error lists the step and copies a report", () => {
    render(<StartupView kind="fatal" step="loading wallets" detail="wallets.json is corrupted" />);
    expect(screen.getByRole("alert")).toHaveTextContent("Zingo PC could not start");
    expect(screen.getByText("loading wallets")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Copy error/ }));
    expect(clipboard.writeText).toHaveBeenCalledWith(
      expect.stringContaining("Step: loading wallets | Error: wallets.json is corrupted"),
    );
  });

  it("Tests that with no wallets Create and Restore open Add wallet on their tab", () => {
    render(<StartupView kind="empty" />);
    fireEvent.click(screen.getByRole("button", { name: /Create new wallet/ }));
    expect(mockNavigate).toHaveBeenCalledWith(routes.ADDNEWWALLET, { state: { mode: "addnew", type: "new" } });
    fireEvent.click(screen.getByRole("button", { name: "Restore wallet" }));
    expect(mockNavigate).toHaveBeenCalledWith(routes.ADDNEWWALLET, { state: { mode: "addnew", type: "seed" } });
  });
});
