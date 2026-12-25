import React from "react";
import { render, screen } from "@testing-library/react";
import SendFlight, { FlightStage } from "./SendFlight";

const stages: FlightStage[] = ["build", "nym", "pool", "conf", "done", "error"];

describe("SendFlight", () => {
  it("Tests that every stage draws, hidden from screen readers", () => {
    stages.forEach((stage) => {
      const { unmount } = render(<SendFlight stage={stage} confirmations={2} />);
      expect(screen.getByTestId("send-flight")).toHaveAttribute("aria-hidden", "true");
      unmount();
    });
  });

  it("Tests that the route draws the three mix nodes", () => {
    render(<SendFlight stage="nym" confirmations={0} />);
    expect(screen.getAllByTestId("send-flight-node")).toHaveLength(3);
  });

  it("Tests that only a failure draws the failure branch", () => {
    const { unmount } = render(<SendFlight stage="conf" confirmations={1} />);
    expect(screen.queryByTestId("send-flight-failed")).not.toBeInTheDocument();
    unmount();
    render(<SendFlight stage="error" confirmations={0} />);
    expect(screen.getByTestId("send-flight-failed")).toBeInTheDocument();
  });
});
