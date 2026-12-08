import React from "react";
import { MemoryRouter as Router } from "react-router-dom";
import Routes from "./Routes";

const Root = () => (
  <Router initialEntries={["/"]}>
    <Routes />
  </Router>
);

export default Root;
