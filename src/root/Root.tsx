import React from "react";
import { MemoryRouter as Router } from "react-router-dom";
import { I18nProvider } from "../i18n/I18nProvider";
import { WallpaperProvider } from "../wallpaper/WallpaperProvider";
import Routes from "./Routes";
import { SnackbarHost } from "../components/ui/Snackbar";

const Root = () => (
  <I18nProvider>
    <WallpaperProvider>
      <Router initialEntries={["/"]}>
        <Routes />
      </Router>
      <SnackbarHost />
    </WallpaperProvider>
  </I18nProvider>
);

export default Root;
