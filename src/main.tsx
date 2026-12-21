import { invoke } from "@tauri-apps/api/core";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { isTauriRuntime } from "./lib/tauri";

function reportFrontendLog(stage: string, message: string) {
  if (!isTauriRuntime()) return;
  void invoke("log_frontend_event", { stage, message }).catch(() => {
    // Ignore logging errors during teardown
  });
}

window.addEventListener("error", (event) => {
  reportFrontendLog("ERROR", `${event.message} (${event.filename}:${event.lineno})`);
});

window.addEventListener("unhandledrejection", (event) => {
  reportFrontendLog("UNHANDLED_REJECTION", String(event.reason));
});

reportFrontendLog("INIT", "Mounting React root");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

reportFrontendLog("READY", "React root mounted");
