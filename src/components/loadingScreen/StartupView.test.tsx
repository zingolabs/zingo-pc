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
    expect(startupStepOf("reading server list")).toBe("check");
    expect(startupStepOf("checking server")).toBe("check");
    expect(startupStepOf("opening wallet")).toBe("file");
    expect(startupStepOf("reading wallet keys")).toBe("keys");
    expect(startupStepOf("connecting to server")).toBe("server");
    expect(startupStepOf("starting sync")).toBe("sync");
  });

  it("Tests that loading shows the wallet and only the step in progress", () => {
    render(<StartupView kind="loading" wallet={wallet} step="reading wallet keys" stalled={false} />);
    expect(screen.getByRole("heading", { name: "Zingo PC" })).toBeInTheDocument();
    expect(screen.getByText("Savings")).toBeInTheDocument();
    expect(screen.getByText(/Mainnet/)).toBeInTheDocument();
    expect(screen.queryByText(/savings\.dat/)).not.toBeInTheDocument();
    expect(screen.getByText("Loading keys…")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "67");
    expect(screen.queryByText(/Reading server info/)).not.toBeInTheDocument();
    expect(screen.queryByText("Taking longer than expected.")).not.toBeInTheDocument();
  });

  it("Tests that the server check names the server when a listed server is checked", () => {
    render(<StartupView kind="loading" wallet={wallet} step="checking server" stalled={false} />);
    expect(screen.getByText("Checking server (zec.rocks:443)…")).toBeInTheDocument();
  });

  it("Tests that a stalled step is named in the notice", () => {
    render(<StartupView kind="loading" wallet={wallet} step="connecting to server" stalled />);
    expect(screen.getByText("Taking longer than expected.")).toBeInTheDocument();
    expect(screen.getByText(/Currently waiting on: Reading server info \(zec\.rocks:443\)/)).toBeInTheDocument();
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

  it("Tests that with no wallets it hands over to Add wallet's first step", () => {
    render(<StartupView kind="empty" />);
    expect(mockNavigate).toHaveBeenCalledWith(routes.ADDNEWWALLET, { replace: true, state: { mode: "addnew" } });
  });
});
