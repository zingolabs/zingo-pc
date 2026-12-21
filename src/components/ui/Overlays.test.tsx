import React from "react";
import ReactModal from "react-modal";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ipcRenderer } from "../../electronBridge";
import { I18nProvider } from "../../i18n/I18nProvider";
import { Drawer, Modal } from "./Modal";
import InfoTip from "./InfoTip";
import { ProgressBar, ProgressRing, StepIndicator } from "./Progress";

jest.mock("../../electronBridge");

beforeAll(() => {
  const root = document.createElement("div");
  root.id = "root";
  document.body.appendChild(root);
  ReactModal.setAppElement("#root");
});

beforeEach(() => (ipcRenderer.invoke as jest.Mock).mockResolvedValue({}));

const withI18n = (node: React.ReactNode) => render(<I18nProvider>{node}</I18nProvider>);

describe("Modal and Drawer", () => {
  it("Tests that an open modal is a dialog named by its title and closes from its X", async () => {
    const onClose = jest.fn();
    withI18n(
      <Modal isOpen onClose={onClose} title="Shield funds" footer={<button type="button">Shield</button>}>
        Body
      </Modal>,
    );
    expect(await screen.findByRole("dialog", { name: "Shield funds" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Shield" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("Tests that a modal that is not dismissible has no X and ignores Escape", async () => {
    const onClose = jest.fn();
    withI18n(
      <Modal isOpen onClose={onClose} title="Sending" dismissible={false}>
        Keep Zingo PC open.
      </Modal>,
    );
    await screen.findByRole("dialog", { name: "Sending" });
    expect(screen.queryByRole("button", { name: "Close" })).not.toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("Tests that a drawer is a dialog too", async () => {
    withI18n(
      <Drawer isOpen onClose={jest.fn()} title="Transaction">
        Details
      </Drawer>,
    );
    expect(await screen.findByRole("dialog", { name: "Transaction" })).toBeInTheDocument();
  });
});

describe("One overlay taking another's place", () => {
  // eslint-disable-next-line testing-library/no-node-access -- the scrim has no role of its own
  const scrim = () => screen.getByRole("dialog").parentElement;

  it("Tests that a drawer opened from the page fades in", () => {
    withI18n(
      <Drawer isOpen onClose={jest.fn()} label="First">
        1
      </Drawer>,
    );
    expect(scrim()).not.toHaveClass("scrimStill");
  });

  it("Tests that a detail replacing another shows at once, and closes with its own exit after", async () => {
    const tree = (second: boolean) => (
      <I18nProvider>
        {second ? (
          <Drawer key="b" isOpen onClose={jest.fn()} label="Second">
            2
          </Drawer>
        ) : (
          <Drawer key="a" isOpen onClose={jest.fn()} label="First">
            1
          </Drawer>
        )}
      </I18nProvider>
    );
    const { rerender } = render(tree(false));
    rerender(tree(true));
    expect(screen.getByRole("dialog", { name: "Second" })).toHaveClass("panelStill");
    expect(scrim()).toHaveClass("scrimStill");
    await waitFor(() => expect(scrim()).not.toHaveClass("scrimStill"));
    expect(scrim()).toHaveClass("scrimOpen");
  });

  it("Tests that a drawer opened later, once the other is gone, fades in again", async () => {
    const { unmount } = withI18n(
      <Drawer isOpen onClose={jest.fn()} label="First">
        1
      </Drawer>,
    );
    unmount();
    await Promise.resolve();
    withI18n(
      <Drawer isOpen onClose={jest.fn()} label="Second">
        2
      </Drawer>,
    );
    expect(screen.getByRole("dialog", { name: "Second" })).not.toHaveClass("panelStill");
  });
});

describe("InfoTip", () => {
  it("Tests that the tip shows on focus, describes the button and hides on Escape", async () => {
    render(<InfoTip label="About fees">Fees go to miners.</InfoTip>);
    const button = screen.getByRole("button", { name: "About fees" });
    await userEvent.tab();
    expect(button).toHaveFocus();
    expect(screen.getByRole("tooltip")).toHaveTextContent("Fees go to miners.");
    expect(button).toHaveAccessibleDescription("Fees go to miners.");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("tooltip")).not.toBeInTheDocument());
  });
});

describe("Progress", () => {
  it("Tests that a bar reports its value as a percentage, clamped to 100", () => {
    render(<ProgressBar value={1.4} label="Sync" tone="syncing" />);
    expect(screen.getByRole("progressbar", { name: "Sync" })).toHaveAttribute("aria-valuenow", "100");
  });

  it("Tests that a ring without a value is indeterminate", () => {
    render(<ProgressRing label="Loading" />);
    expect(screen.getByRole("progressbar", { name: "Loading" })).not.toHaveAttribute("aria-valuenow");
  });

  it("Tests that the step running now is marked as the current step", () => {
    render(
      <StepIndicator
        steps={[
          { label: "Creating your transaction", state: "done" },
          { label: "Sending it through NYM", state: "now" },
          { label: "In mempool", state: "todo" },
        ]}
      />,
    );
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(items[1]).toHaveAttribute("aria-current", "step");
    expect(items[1]).toHaveTextContent("Sending it through NYM");
  });
});
