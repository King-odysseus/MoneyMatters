import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, useNavigate } from "react-router-dom";
import { HeroUIProvider } from "@heroui/react";
import App from "./App";
import { ConfirmHost } from "./components/confirm";
import { AuthProvider } from "./auth";
import "./tailwind.css";
import "./tokens.css";
import "./app.css";

// HeroUI needs a router to open its portals (dropdowns, modals) inside the
// app; bridge it to react-router's navigate.
function AppProviders({ children }) {
  const navigate = useNavigate();
  // locale drives the date pickers' month, day and year order.
  return <HeroUIProvider navigate={navigate} locale="en-GB">{children}</HeroUIProvider>;
}

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <AppProviders>
          <App />
          <ConfirmHost />
        </AppProviders>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>,
);