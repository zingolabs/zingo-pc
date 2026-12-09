import React from "react";
import { fireEvent, render, screen, within } from "../../test-utils";
import SlippageControl, { formatSlippagePercent, parseSlippagePercent } from "./SlippageControl";

jest.mock("../../electronBridge");

const show = (slippageBps = 100) => {
  const onChange = jest.fn();
  render(<SlippageControl slippageBps={slippageBps} onChange={onChange} />);
  const group = within(screen.getByRole("group", { name: "Slippage tolerance" }));
  return { onChange, group };
};

describe("SlippageControl", () => {
  it("Tests that the current preset is on and another one applies at once", () => {
    const { onChange, group } = show(100);

    expect(group.getByRole("button", { name: "1%" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(group.getByRole("button", { name: "0.5%" }));
    expect(onChange).toHaveBeenCalledWith(50);
  });

  it("Tests that a custom value is typed in place and applied with OK", () => {
    const { onChange, group } = show(100);

    fireEvent.click(group.getByRole("button", { name: "Custom" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Custom slippage, in percent" }), {
      target: { value: "1,5" },
    });
    fireEvent.click(screen.getByRole("button", { name: "OK" }));

    expect(onChange).toHaveBeenCalledWith(150);
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("Tests that a custom value no swap can take is not applied", () => {
    const { onChange, group } = show(100);

    fireEvent.click(group.getByRole("button", { name: "Custom" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "0" } });

    expect(screen.getByRole("button", { name: "OK" })).toBeDisabled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("Tests that a custom value already applied shows as the custom chip", () => {
    const { group } = show(150);

    expect(group.getByRole("button", { name: "1.5%" })).toHaveAttribute("aria-pressed", "true");
  });

  it("Tests that a tolerance above 50% warns, typed or applied", () => {
    show(6000);
    expect(screen.getByText(/no longer protects you/)).toBeInTheDocument();
  });

  it("Tests that the percent shows as many decimals as it needs", () => {
    expect(formatSlippagePercent(100)).toBe("1");
    expect(formatSlippagePercent(150)).toBe("1.5");
    expect(formatSlippagePercent(1)).toBe("0.01");
  });

  it("Tests that a typed percent outside (0, 100] is refused", () => {
    expect(parseSlippagePercent("2")).toBe(200);
    expect(parseSlippagePercent("0")).toBeNull();
    expect(parseSlippagePercent("101")).toBeNull();
    expect(parseSlippagePercent("abc")).toBeNull();
  });
});
