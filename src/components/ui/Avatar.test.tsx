import React from "react";
import { render, screen } from "@testing-library/react";
import { WalletIcon } from "lucide-react";
import Avatar from "./Avatar";

describe("Avatar", () => {
  it.each([
    ["small", "var(--icon-avatar-small)"],
    ["mini", "var(--icon-avatar-mini)"],
    ["regular", "var(--icon-md)"],
    ["large", "var(--icon-lg)"],
  ] as const)("Tests that a %s avatar's icon keeps room inside its circle", (size, length) => {
    render(<Avatar tone="wallet" icon={WalletIcon} size={size} testId="avatar" />);
    // eslint-disable-next-line testing-library/no-node-access
    expect(screen.getByTestId("avatar").querySelector("svg")).toHaveStyle({ width: length });
  });
});
