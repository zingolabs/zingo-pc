import React from "react";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { render } from "../../test-utils";
import { CreationTypeEnum, ServerChainNameEnum, WalletType } from "../appstate";

const mockInvoke = jest.fn();
jest.mock("../../electronBridge", () => ({
  ipcRenderer: { invoke: (...args: unknown[]) => mockInvoke(...args), on: jest.fn(), send: jest.fn() },
  clipboard: { writeText: jest.fn() },
  shell: { openExternal: jest.fn() },
}));

const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({
  ...jest.requireActual("react-router-dom"),
  useNavigate: () => mockNavigate,
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const SeedBackup = require("./SeedBackup").default;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const SeedBackupNotice = require("../dashboard/components/SeedBackupNotice").default;

const WORDS = Array.from({ length: 24 }, (_, i) => `word${String.fromCharCode(97 + i)}`);

const wallet = (backedUp?: boolean): WalletType => ({
  id: 7,
  fileName: "w.dat",
  alias: "Savings",
  chain_name: ServerChainNameEnum.mainChainName,
  creationType: CreationTypeEnum.Seed,
  uri: "",
  selection: "auto" as WalletType["selection"],
  performanceLevel: "High" as WalletType["performanceLevel"],
  ...(backedUp === undefined ? {} : { backedUp }),
});

const answerReveal = (revealed: boolean) =>
  mockInvoke.mockImplementation(async (channel: string) =>
    channel === "secrets:reveal"
      ? revealed
        ? { revealed, seed: WORDS.join(" "), ufvk: "uview1" }
        : { revealed }
      : null,
  );

const renderFlow = (state?: unknown) => {
  const onClose = jest.fn();
  const markBackedUp = jest.fn().mockResolvedValue(undefined);
  render(<SeedBackup onClose={onClose} markBackedUp={markBackedUp} />, {
    contextOverrides: { currentWallet: wallet(false), birthday: 2410000 },
    initialRoute: { pathname: "/seedbackup", state },
  });
  return { onClose, markBackedUp };
};

/** Types into the word field and presses Enter. */
const typeWord = (word: string) => {
  const field = screen.getByRole("textbox");
  fireEvent.change(field, { target: { value: word } });
  fireEvent.keyDown(field, { key: "Enter" });
};

beforeEach(() => {
  jest.clearAllMocks();
  // Positions 1, 2 and 3: the draw takes the first three distinct values.
  let next = 0;
  jest.spyOn(window.crypto, "getRandomValues").mockImplementation((array) => {
    (array as Uint32Array)[0] = next++;
    return array;
  });
});

afterEach(() => jest.restoreAllMocks());

describe("SeedBackup", () => {
  it("reads nothing until the user goes on, and stays when the system says no", async () => {
    answerReveal(false);
    renderFlow();

    expect(screen.getByText("A few important things to know")).toBeInTheDocument();
    expect(mockInvoke).not.toHaveBeenCalledWith("secrets:reveal", expect.anything());

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled());

    expect(mockInvoke).toHaveBeenCalledWith("secrets:reveal", true);
    expect(screen.getByText("A few important things to know")).toBeInTheDocument();
  });

  it("shows the words veiled, and goes on only once they are written down", async () => {
    answerReveal(true);
    renderFlow();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("Write down your seed phrase")).toBeInTheDocument();

    // Veiled, the words are hidden from assistive tech as well as blurred.
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show words" }));
    expect(screen.getByRole("list")).toHaveTextContent("worda");
    expect(screen.getByRole("button", { name: "Hide words" })).toBeInTheDocument();

    const saved = screen.getByRole("button", { name: "I saved it" });
    expect(saved).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox"));
    expect(saved).toBeEnabled();
  });

  it("takes three words back, refuses a wrong one, and records the backup", async () => {
    answerReveal(true);
    const { markBackedUp } = renderFlow();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("Write down your seed phrase")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "I saved it" }));

    expect(screen.getByText("WORD #1")).toBeInTheDocument();
    typeWord("wordz");
    expect(screen.getByRole("alert")).toHaveTextContent("That's not word #1");

    typeWord("worda");
    expect(await screen.findByText("WORD #2")).toBeInTheDocument();
    typeWord("wordb");
    expect(await screen.findByText("WORD #3")).toBeInTheDocument();
    typeWord("wordc");

    expect(await screen.findByText("Seed backup complete")).toBeInTheDocument();
    expect(markBackedUp).toHaveBeenCalledWith(7);
  });

  // Verify again: the system asks first, and the check comes straight after.
  it("goes straight to the check when verifying again", async () => {
    answerReveal(true);
    renderFlow({ step: "confirm" });

    expect(await screen.findByText("Confirm your phrase")).toBeInTheDocument();
    expect(mockInvoke).toHaveBeenCalledWith("secrets:reveal", true);
    expect(await screen.findByText("WORD #1")).toBeInTheDocument();
  });
});

describe("SeedBackupNotice", () => {
  const renderNotice = (w: WalletType, readOnly = false) =>
    render(<SeedBackupNotice />, { contextOverrides: { currentWallet: w, readOnly } });

  it("asks a wallet created here to back up its seed", () => {
    renderNotice(wallet(false));
    fireEvent.click(screen.getByRole("button", { name: "Back up" }));
    expect(mockNavigate).toHaveBeenCalledWith("/seedbackup");
  });

  // Restored from its seed: the user has it already. From before the check:
  // nobody is nagged about a wallet they may have backed up long ago.
  it("leaves restored, older and view-only wallets alone", () => {
    renderNotice(wallet(true));
    renderNotice(wallet());
    renderNotice(wallet(false), true);
    expect(screen.queryByRole("button", { name: "Back up" })).not.toBeInTheDocument();
  });
});
