import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { LensSurface } from "./components/LensSurface";
import { SplashSurface } from "./components/SplashSurface";
import "./styles.css";

const root = document.getElementById("root");

if (!root) throw new Error("Gideon root element was not found.");

const surface = window.location.hash === "#lens" ? <LensSurface />
  : window.location.hash === "#splash" ? <SplashSurface />
    : <App />;

createRoot(root).render(
  <StrictMode>
    <ErrorBoundary>
      {surface}
    </ErrorBoundary>
  </StrictMode>,
);
