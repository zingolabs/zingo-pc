import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ArrowDownLeftIcon, InboxIcon } from "lucide-react";
import { Card, Inset } from "./Card";
import { Badge, StatusPill } from "./Badge";
import AlertBanner from "./AlertBanner";
import { EmptyState, Skeleton } from "./EmptyState";
import Avatar from "./Avatar";
import ListRow from "./ListRow";

describe("Card", () => {
  it("Tests that a card renders as a section unless another element is asked for", () => {
    render(
      <>
        <Card aria-label="Balance">
          <Inset>0.5 ZEC</Inset>
        </Card>
        <Card as="article" aria-label="Wallet" />
      </>,
    );
    expect(screen.getByRole("region", { name: "Balance" })).toHaveClass("card");
    expect(screen.getByRole("article", { name: "Wallet" })).toHaveClass("card");
    expect(screen.getByText("0.5 ZEC")).toHaveClass("inset");
  });
});

describe("Badge and StatusPill", () => {
  it("Tests that the tone picks the colours of the label", () => {
    render(
      <>
        <Badge tone="nym">Nym</Badge>
        <StatusPill tone="warning">Pending</StatusPill>
      </>,
    );
    expect(screen.getByText("Nym")).toHaveClass("badge", "toneNym");
    expect(screen.getByText("Pending")).toHaveClass("pill", "toneWarning");
  });
});

describe("AlertBanner", () => {
  it("Tests that a danger banner is announced as an alert with its title and action", () => {
    render(
      <AlertBanner tone="danger" title="Shielding failed" action={<button type="button">Try again</button>}>
        Your transparent funds were not moved.
      </AlertBanner>,
    );
    const banner = screen.getByRole("alert");
    expect(banner).toHaveTextContent("Shielding failed");
    expect(banner).toHaveTextContent("Your transparent funds were not moved.");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("Tests that a warning banner is a polite status", () => {
    render(<AlertBanner tone="warning">Waiting for the Nym mixnet.</AlertBanner>);
    expect(screen.getByRole("status")).toHaveClass("bannerWarning");
  });
});

describe("EmptyState and Skeleton", () => {
  it("Tests that the empty state shows its title, text and action", () => {
    render(
      <EmptyState icon={InboxIcon} title="No messages yet" action={<button type="button">Send</button>}>
        Memos you send and receive show here.
      </EmptyState>,
    );
    expect(screen.getByText("No messages yet")).toBeInTheDocument();
    expect(screen.getByText("Memos you send and receive show here.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send" })).toBeInTheDocument();
  });

  it("Tests that a skeleton is hidden from screen readers and takes the size it is given", () => {
    render(<Skeleton width="120px" height="16px" testId="skeleton" />);
    const block = screen.getByTestId("skeleton");
    expect(block).toHaveAttribute("aria-hidden", "true");
    expect(block).toHaveStyle({ width: "120px", height: "16px" });
  });
});

describe("Avatar", () => {
  it("Tests that an avatar without an icon shows the first letter of the name", () => {
    render(<Avatar tone={2} name=" alice" />);
    expect(screen.getByText("A")).toHaveClass("avatar", "category2");
  });

  it("Tests that a failed transaction's avatar takes the danger tone", () => {
    render(<Avatar tone="danger" icon={ArrowDownLeftIcon} corner={<span>ETH</span>} testId="avatar" />);
    expect(screen.getByTestId("avatar")).toHaveClass("avatar", "toneDanger");
    expect(screen.getByText("ETH")).toBeInTheDocument();
  });

  it("Tests that an avatar shows its text as written when it has one", () => {
    render(<Avatar tone="warning" text="+3" name="Others" size="medium" testId="avatar" />);
    expect(screen.getByTestId("avatar")).toHaveTextContent("+3");
    expect(screen.getByTestId("avatar")).toHaveClass("toneWarning", "avatarMedium");
  });
});

describe("ListRow", () => {
  it("Tests that a row with an action is a button and runs it on click", async () => {
    const onClick = jest.fn();
    render(<ListRow title="Received" subtitle="Today · 10:42" trailing="+2.5 ZEC" onClick={onClick} />);
    await userEvent.click(screen.getByRole("button", { name: /Received/ }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("Tests that a row without an action is plain content", () => {
    render(<ListRow title="Zingo DAO" />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByText("Zingo DAO")).toBeInTheDocument();
  });
});
