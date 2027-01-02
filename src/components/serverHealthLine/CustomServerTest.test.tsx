import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import { render } from "../../test-utils";
import CustomServerTest from "./CustomServerTest";
import { ServerChainNameEnum } from "../appstate";
import { native } from "../../electronBridge";

jest.mock("../../electronBridge");

const probe = native.probe_server as jest.Mock;

const target = (host: string, port: number) => ({ host, port, resolved: ["203.0.113.7"], literal: false });

const verified = (chain_name: string, host = "mine.example", port = 9067) =>
  JSON.stringify({
    ...target(host, port),
    outcome: "verified",
    latency_ms: 120,
    chain_name,
    block_height: 2845190,
    details: {
      version: "v0.4.2",
      vendor: "Zingo Labs",
      chain_name,
      latest_block_height: 2845190,
      sapling_activation_height: 419200,
    },
  });

const test_ = (uri: string, currentUri = "https://zec.rocks:443") => {
  render(<CustomServerTest uri={uri} chainName={ServerChainNameEnum.mainChainName} currentUri={currentUri} />);
  fireEvent.click(screen.getByRole("button", { name: "Test server" }));
};

beforeEach(() => probe.mockReset());

describe("CustomServerTest", () => {
  it("Tests that each step is listed and the server is said to work but not be in use when it answers on the wallet's network", async () => {
    probe.mockResolvedValue(verified("main"));
    test_("https://mine.example:9067");

    expect(await screen.findByText(/isn't in use yet/)).toBeInTheDocument();
    expect(probe).toHaveBeenCalledWith("https://mine.example:9067");
    expect(screen.getByText("Testing mine.example:9067…")).toBeInTheDocument();
    expect(screen.getByText("DNS resolved to 203.0.113.7")).toBeInTheDocument();
    expect(screen.getByText("GetLightdInfo responded in 120 ms")).toBeInTheDocument();
    expect(screen.getByText("Endpoint verified: Mainnet, block 2,845,190")).toBeInTheDocument();
  });

  it("Tests that the server is said to be the one in use when the typed address is the wallet's", async () => {
    probe.mockResolvedValue(verified("main", "zec.rocks", 443));
    test_("https://zec.rocks:443");

    expect(await screen.findByText("Works. This is the server Zingo is using.")).toBeInTheDocument();
  });

  it("Tests that a server is refused, with the details on request, when it is on another network", async () => {
    probe.mockResolvedValue(verified("test", "testnet.example", 443));
    test_("https://testnet.example:443");

    expect(await screen.findByText("This server is on Testnet, not Mainnet.")).toBeInTheDocument();
    expect(screen.queryByText(/version: v0.4.2/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    expect(screen.getByText(/version: v0.4.2 \| chainName: test \| blockHeight: 2845190/)).toBeInTheDocument();
  });

  it("Tests that the host is blamed when its name does not resolve", async () => {
    probe.mockResolvedValue(
      JSON.stringify({ outcome: "unresolved", host: "nowhere.example", port: 443, cause: "no such host" }),
    );
    test_("https://nowhere.example");

    expect(await screen.findByText("Couldn't resolve nowhere.example")).toBeInTheDocument();
    expect(screen.getByText("Check the host for typos.")).toBeInTheDocument();
    expect(screen.queryByText(/DNS resolved/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    expect(screen.getByText("no such host")).toBeInTheDocument();
  });

  it("Tests that the node and the port are blamed when the address resolves but does not connect", async () => {
    probe.mockResolvedValue(
      JSON.stringify({ ...target("mine.example", 9067), outcome: "unreachable", cause: "connection refused" }),
    );
    test_("https://mine.example:9067");

    expect(await screen.findByText("Couldn't connect to mine.example:9067")).toBeInTheDocument();
    expect(screen.getByText("DNS resolved to 203.0.113.7")).toBeInTheDocument();
    expect(screen.getByText("Check that your node is running and the port is open.")).toBeInTheDocument();
  });

  it("Tests that the wait is named when the server connects and never answers", async () => {
    probe.mockResolvedValue(
      JSON.stringify({ ...target("mine.example", 9067), outcome: "noAnswer", after_seconds: 10 }),
    );
    test_("https://mine.example:9067");

    expect(await screen.findByText("No response on port 9067 after 10 s")).toBeInTheDocument();
  });

  it("Tests that the kind of server is questioned when it answers with an error", async () => {
    probe.mockResolvedValue(
      JSON.stringify({ ...target("mine.example", 9067), outcome: "refused", cause: "unimplemented" }),
    );
    test_("https://mine.example:9067");

    expect(await screen.findByText("The server answered with an error")).toBeInTheDocument();
    expect(screen.getByText("Check that this is a Zcash indexer (zingod, Zaino or lightwalletd).")).toBeInTheDocument();
  });

  it("Tests that the address is blamed when the native layer refuses it", async () => {
    probe.mockRejectedValue(new Error("the server address has no host"));
    test_("https://");

    expect(await screen.findByText("the server address has no host")).toBeInTheDocument();
    expect(screen.getByText("Check the address and try again.")).toBeInTheDocument();
  });
});
