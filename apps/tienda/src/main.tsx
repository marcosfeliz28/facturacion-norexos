import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "@fontsource/instrument-serif/latin-400.css";
import "@fontsource/instrument-serif/latin-400-italic.css";
import "@fontsource-variable/manrope/wght.css";
import "./styles.css";
import "./ropa.css";
import "./plataforma-antes.css";
import "./caja-visual.css";
import "./vitrina.css";
import "./futuro.css";
import "./marcas.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
