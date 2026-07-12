import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { LensSurface } from "./components/LensSurface";
import "./styles.css";

const root = document.getElementById("root");

if (!root) throw new Error("Gideon root element was not found.");

const isLens = window.location.hash === "#lens";

createRoot(root).render(
  <StrictMode>
    <ErrorBoundary>
      {isLens ? <LensSurface /> : <App />}
    </ErrorBoundary>
  </StrictMode>,
);
