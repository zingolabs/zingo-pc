import React from "react";
import { MemoryRouter as Router } from "react-router-dom";
import { I18nProvider } from "../i18n/I18nProvider";
import Routes from "./Routes";

const Root = () => (
  <I18nProvider>
    <Router initialEntries={["/"]}>
      <Routes />
    </Router>
  </I18nProvider>
);

export default Root;
