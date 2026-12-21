import React from "react";
import { render, screen } from "@testing-library/react";
import SendFlight, { FlightStage } from "./SendFlight";

const stages: FlightStage[] = ["build", "nym", "pool", "conf", "done", "error"];

describe("SendFlight", () => {
  it("Tests that every stage draws, with Nym on and off, hidden from screen readers", () => {
    stages.forEach((stage) =>
      [true, false].forEach((nymOn) => {
        const { unmount } = render(<SendFlight stage={stage} nymOn={nymOn} confirmations={2} />);
        expect(screen.getByTestId("send-flight")).toHaveAttribute("aria-hidden", "true");
        unmount();
      }),
    );
  });

  it("Tests that the Nym route draws three mix nodes and the direct one none", () => {
    const { unmount } = render(<SendFlight stage="nym" nymOn confirmations={0} />);
    expect(screen.getAllByTestId("send-flight-node")).toHaveLength(3);
    unmount();
    render(<SendFlight stage="nym" nymOn={false} confirmations={0} />);
    expect(screen.queryAllByTestId("send-flight-node")).toHaveLength(0);
  });

  it("Tests that only a failure draws the failure branch", () => {
    const { unmount } = render(<SendFlight stage="conf" nymOn confirmations={1} />);
    expect(screen.queryByTestId("send-flight-failed")).not.toBeInTheDocument();
    unmount();
    render(<SendFlight stage="error" nymOn confirmations={0} />);
    expect(screen.getByTestId("send-flight-failed")).toBeInTheDocument();
  });
});
