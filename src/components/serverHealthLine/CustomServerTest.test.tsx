import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import { render } from "../../test-utils";
import CustomServerTest from "./CustomServerTest";
import { ServerChainNameEnum } from "../appstate";
import { native } from "../../electronBridge";

jest.mock("../../electronBridge");

const lightdInfo = native.get_lightd_info_server as jest.Mock;

const info = (chain_name: string) =>
  JSON.stringify({
    version: "v0.4.2",
    vendor: "Zingo Labs",
    chain_name,
    block_height: 2845190,
    sapling_activation_height: 419200,
    consensus_branch_id: "4dec4df0",
  });

const test_ = (uri: string, currentUri = "https://zec.rocks:443") => {
  render(<CustomServerTest uri={uri} chainName={ServerChainNameEnum.mainChainName} currentUri={currentUri} />);
  fireEvent.click(screen.getByRole("button", { name: "Test server" }));
};

beforeEach(() => lightdInfo.mockReset());

describe("CustomServerTest", () => {
  it("asks the typed server straight, and says it works but is not in use yet", async () => {
    lightdInfo.mockResolvedValue(info("main"));
    test_("https://mine.example:9067");

    expect(await screen.findByText(/isn't in use yet/)).toBeInTheDocument();
    expect(lightdInfo).toHaveBeenCalledWith("https://mine.example:9067");
    expect(screen.getByText("Testing mine.example:9067…")).toBeInTheDocument();
    expect(screen.getByText("Endpoint verified: Mainnet, block 2,845,190")).toBeInTheDocument();
  });

  it("says so when the typed server is the one in use", async () => {
    lightdInfo.mockResolvedValue(info("main"));
    test_("https://zec.rocks:443");

    expect(await screen.findByText("Works. This is the server Zingo is using.")).toBeInTheDocument();
  });

  it("refuses a server on another network, with the details on request", async () => {
    lightdInfo.mockResolvedValue(info("test"));
    test_("https://testnet.example:443");

    expect(await screen.findByText("This server is on Testnet, not Mainnet.")).toBeInTheDocument();
    expect(screen.queryByText(/version: v0.4.2/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    expect(screen.getByText(/version: v0.4.2 \| chainName: test/)).toBeInTheDocument();
  });

  it("says what failed when the server does not answer", async () => {
    lightdInfo.mockRejectedValue(new Error("dns error: no such host"));
    test_("https://nowhere.example");

    expect(await screen.findByText("No answer from nowhere.example:443")).toBeInTheDocument();
    expect(screen.getByText(/Check the host for typos/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    expect(screen.getByText(/no such host/)).toBeInTheDocument();
  });
});
