import React from "react";
import { render } from "@testing-library/react";
import * as icons from "./SidebarIcons";

describe("SidebarIcons", () => {
  it.each(Object.entries(icons))(
    "Tests that %s has a base part and an accent part the active item paints",
    (_, Glyph) => {
      const { container } = render(<Glyph />);
      // eslint-disable-next-line testing-library/no-container, testing-library/no-node-access
      expect(container.querySelectorAll(".zingoBase").length).toBeGreaterThan(0);
      // eslint-disable-next-line testing-library/no-container, testing-library/no-node-access
      expect(container.querySelectorAll(".zingoAccent").length).toBeGreaterThan(0);
    },
  );
});
