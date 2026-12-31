import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import "./styles.css";
import "./hyperswitch.css";
// Parity layer last: hyperswitch.css re-declares .card/.sidebar/.btn and was winning.
import "./hs-theme.css";
import "./home-ref.css";
import "./developer.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
