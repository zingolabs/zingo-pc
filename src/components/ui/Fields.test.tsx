import React, { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ClipboardIcon } from "lucide-react";
import TextField, { TextArea } from "./TextField";
import Select from "./Select";
import { Checkbox, Radio, Switch } from "./Choice";
import IconButton from "./IconButton";

describe("TextField", () => {
  it("Tests that the label names the field and the help line describes it", async () => {
    render(<TextField label="Address" help="Not a Zcash address" tone="invalid" />);
    const input = screen.getByLabelText("Address");
    expect(input).toHaveAccessibleDescription("Not a Zcash address");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveClass("input", "invalid");
    await userEvent.type(input, "zs1");
    expect(input).toHaveValue("zs1");
  });

  it("Tests that trailing buttons sit inside the field when given", () => {
    render(<TextField label="Address" mono trailing={<IconButton icon={ClipboardIcon} label="Paste" />} />);
    expect(screen.getByLabelText("Address")).toHaveClass("mono", "withTrailing");
    expect(screen.getByRole("button", { name: "Paste" })).toBeInTheDocument();
  });

  it("Tests that a text area takes its label the same way", () => {
    render(<TextArea label="Memo" tone="valid" />);
    expect(screen.getByLabelText("Memo")).toHaveClass("input", "valid");
  });
});

describe("Select", () => {
  it("Tests that choosing an option reports its value", async () => {
    const onChange = jest.fn();
    render(
      <Select
        label="Explorer"
        defaultValue="a"
        onChange={(e) => onChange(e.target.value)}
        options={[
          { value: "a", label: "Zcash Explorer App" },
          { value: "b", label: "ZecBlock" },
        ]}
      />,
    );
    await userEvent.selectOptions(screen.getByLabelText("Explorer"), "b");
    expect(onChange).toHaveBeenCalledWith("b");
  });
});

describe("Checkbox and Radio", () => {
  it("Tests that a click on the label toggles the checkbox", async () => {
    render(<Checkbox label="Expand pools on open" />);
    await userEvent.click(screen.getByText("Expand pools on open"));
    expect(screen.getByRole("checkbox", { name: "Expand pools on open" })).toBeChecked();
  });

  it("Tests that radios with one name keep a single choice", async () => {
    render(
      <>
        <Radio name="mode" label="Auto" defaultChecked />
        <Radio name="mode" label="Custom" />
      </>,
    );
    await userEvent.click(screen.getByLabelText("Custom"));
    expect(screen.getByRole("radio", { name: "Custom" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Auto" })).not.toBeChecked();
  });
});

describe("Switch", () => {
  const Harness = () => {
    const [on, setOn] = useState(false);
    return <Switch checked={on} onChange={setOn} label="Nym mixnet" tone="nym" />;
  };

  it("Tests that a click flips the switch and reports the state", async () => {
    render(<Harness />);
    const toggle = screen.getByRole("switch", { name: "Nym mixnet" });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "true");
    expect(toggle).toHaveClass("switchNym");
  });
});
