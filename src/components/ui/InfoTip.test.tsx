import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import InfoTip from "./InfoTip";

const placeBubble = (left: number, right: number) =>
  jest
    .spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockReturnValue({ left, right, top: 0, bottom: 0, width: right - left, height: 0 } as DOMRect);

describe("InfoTip", () => {
  afterEach(() => jest.restoreAllMocks());

  it("Tests that the bubble moves left by what it overflows when it would cross the window's right edge", () => {
    window.innerWidth = 1000;
    placeBubble(900, 1100);
    render(<InfoTip label="About rescan">Reads the chain again.</InfoTip>);
    fireEvent.focus(screen.getByRole("button", { name: "About rescan" }));
    expect(screen.getByRole("tooltip")).toHaveStyle({ transform: "translateX(calc(-50% + -108px))" });
  });

  it("Tests that the bubble stays centred over the icon when it fits", () => {
    window.innerWidth = 1000;
    placeBubble(400, 600);
    render(<InfoTip label="About rescan">Reads the chain again.</InfoTip>);
    fireEvent.focus(screen.getByRole("button", { name: "About rescan" }));
    expect(screen.getByRole("tooltip")).not.toHaveAttribute("style");
  });
});
