import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SendIcon, XIcon } from "lucide-react";
import Button from "./Button";
import IconButton from "./IconButton";

describe("Button", () => {
  it("Tests that a click runs the action when the button is enabled", async () => {
    const onClick = jest.fn();
    render(
      <Button variant="primary" icon={SendIcon} onClick={onClick}>
        Send
      </Button>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Send" })).toHaveAttribute("type", "button");
  });

  it("Tests that a busy button ignores clicks and says it is busy", async () => {
    const onClick = jest.fn();
    render(
      <Button variant="nym" busy onClick={onClick}>
        Confirm & send
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Confirm & send" });
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
  });

  it("Tests that the variant and size pick the button's classes", () => {
    render(
      <Button variant="dangerText" size="small">
        Delete
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Delete" });
    expect(button).toHaveClass("button", "dangerText", "small");
  });
});

describe("IconButton", () => {
  it("Tests that the label names the button and shows as its tooltip", async () => {
    const onClick = jest.fn();
    render(<IconButton icon={XIcon} label="Close" onClick={onClick} />);
    const button = screen.getByRole("button", { name: "Close" });
    expect(button).toHaveAttribute("title", "Close");
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
