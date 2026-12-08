import React from "react";
import { render, screen } from "@testing-library/react";
import { LockIcon } from "lucide-react";
import Icon from "./Icon";

describe("Icon", () => {
  it("Tests that an icon without a title is hidden from assistive tech", () => {
    render(<Icon icon={LockIcon} testId="icon" />);
    const svg = screen.getByTestId("icon");
    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg).toHaveStyle({ width: "1em" });
  });

  it("Tests that a title names the icon and shows as a tooltip", () => {
    render(<Icon icon={LockIcon} title="Locked" />);
    expect(screen.getByRole("img", { name: "Locked" })).toBeInTheDocument();
    expect(screen.getByTitle("Locked")).toBeInTheDocument();
  });

  it("Tests that the token sizes read the theme's custom properties", () => {
    render(<Icon icon={LockIcon} size="md" testId="icon" />);
    expect(screen.getByTestId("icon").style.width).toBe("var(--icon-md)");
  });
});
