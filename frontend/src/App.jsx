import { Spinner } from "@heroui/react";
import { Suspense, lazy } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import Shell from "./components/Shell";
import { useAuth } from "./auth";
import SignIn from "./pages/SignIn";

const Dashboard = lazy(() => import("./pages/Dashboard"));
const Expenses = lazy(() => import("./pages/Expenses"));
const ForgotPassword = lazy(() => import("./pages/ForgotPassword"));
const InviteAccept = lazy(() => import("./pages/InviteAccept"));
const Ledger = lazy(() => import("./pages/Ledger"));
const Mortgage = lazy(() => import("./pages/Mortgage"));
const Onboarding = lazy(() => import("./pages/Onboarding"));
const Budgets = lazy(() => import("./pages/Budgets"));
const Calendar = lazy(() => import("./pages/Calendar"));
const History = lazy(() => import("./pages/History"));
const ImportExport = lazy(() => import("./pages/ImportExport"));
const NetWorth = lazy(() => import("./pages/NetWorth"));
const Reports = lazy(() => import("./pages/Reports"));
const Income = lazy(() => import("./pages/Income"));
const Pots = lazy(() => import("./pages/Pots"));
const Settings = lazy(() => import("./pages/Settings"));
const Setup = lazy(() => import("./pages/Setup"));
const SignUp = lazy(() => import("./pages/SignUp"));
const Transactions = lazy(() => import("./pages/Transactions"));
const LiveExpenses = lazy(() => import("./pages/Transactions").then((m) => ({ default: m.LiveExpenses })));
const CheckUp = lazy(() => import("./pages/CheckUp"));
const Payday = lazy(() => import("./pages/Payday"));
const SharedCosts = lazy(() => import("./pages/SharedCosts"));
const Forecast = lazy(() => import("./pages/Forecast"));
const MonthlySummary = lazy(() => import("./pages/MonthlySummary"));
const Debts = lazy(() => import("./pages/Debts"));
const Renewals = lazy(() => import("./pages/Renewals"));

// The feature screens share one file, so they share one download.
const feature = (name) => lazy(() => import("./pages/FeatureScreens").then((m) => ({ default: m[name] })));
const Accounts = feature("Accounts");
const Assistant = feature("Assistant");
const ChatHistory = feature("ChatHistory");
const Challenge = feature("Challenge");
const Fees = feature("Fees");
const Investments = feature("Investments");
const Projects = feature("Projects");
const TBills = feature("TBills");
const YearEnd = feature("YearEnd");

function Loading() {
  return (
    <div className="auth-main">
      <Spinner label="Loading..." />
    </div>
  );
}

// Gate for signed-in, onboarded pages: waits for /api/me/, sends signed-out
// visitors to sign-in and members mid-onboarding to the onboarding wizard.
function RequireOnboarded({ children }) {
  const { me } = useAuth();
  const location = useLocation();
  if (me === null) return <Loading />;
  if (!me) return <Navigate to="/signin" state={{ from: location }} replace />;
  if (!me.onboarded) return <Navigate to="/onboarding" replace />;
  // The menu stays put while a page is still arriving.
  return <Shell><Suspense fallback={<Loading />}>{children}</Suspense></Shell>;
}

// Gate for the public auth pages: already-signed-in users skip ahead.
function RedirectIfSignedIn({ children, dest }) {
  const { me } = useAuth();
  if (me === null) return <Loading />;
  if (me) return <Navigate to={dest} replace />;
  return children;
}

export default function App() {
  return (
    <Suspense fallback={<Loading />}>
    <Routes>
      <Route path="/signin" element={
        <RedirectIfSignedIn dest="/">
          <SignIn />
        </RedirectIfSignedIn>
      } />
      <Route path="/signup" element={
        <RedirectIfSignedIn dest="/">
          <SignUp />
        </RedirectIfSignedIn>
      } />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/invite/:token" element={<InviteAccept />} />
      <Route path="/onboarding" element={<Onboarding />} />
      <Route path="/" element={<RequireOnboarded><Dashboard /></RequireOnboarded>} />
      <Route path="/ledger" element={<RequireOnboarded><Ledger /></RequireOnboarded>} />
      {/* /expenses is the live one-off expense screen; /bills keeps the
          recurring-expense grid (pages/Expenses.jsx). */}
      <Route path="/expenses" element={<RequireOnboarded><LiveExpenses /></RequireOnboarded>} />
      <Route path="/bills" element={<RequireOnboarded><Expenses /></RequireOnboarded>} />
      <Route path="/income" element={<RequireOnboarded><Income /></RequireOnboarded>} />
      <Route path="/budgets" element={<RequireOnboarded><Budgets /></RequireOnboarded>} />
      <Route path="/pots" element={<RequireOnboarded><Pots /></RequireOnboarded>} />
      <Route path="/transactions" element={<RequireOnboarded><Transactions /></RequireOnboarded>} />
      <Route path="/mortgage" element={<RequireOnboarded><Mortgage /></RequireOnboarded>} />
      <Route path="/calendar" element={<RequireOnboarded><Calendar /></RequireOnboarded>} />
      <Route path="/reports" element={<RequireOnboarded><Reports /></RequireOnboarded>} />
      <Route path="/networth" element={<RequireOnboarded><NetWorth /></RequireOnboarded>} />
      <Route path="/data" element={<RequireOnboarded><ImportExport /></RequireOnboarded>} />
      <Route path="/history" element={<RequireOnboarded><History /></RequireOnboarded>} />
      <Route path="/settings" element={<RequireOnboarded><Settings /></RequireOnboarded>} />
      {/* Old addresses: bookmarks and links from before Settings absorbed these pages. */}
      <Route path="/configuration" element={<Navigate to="/settings" replace />} />
      <Route path="/profile" element={<Navigate to="/settings?tab=profile" replace />} />
      <Route path="/assistant" element={<RequireOnboarded><Assistant /></RequireOnboarded>} />
      <Route path="/assistant/history" element={<RequireOnboarded><ChatHistory /></RequireOnboarded>} />
      <Route path="/challenge" element={<RequireOnboarded><Challenge /></RequireOnboarded>} />
      <Route path="/yearend" element={<RequireOnboarded><YearEnd /></RequireOnboarded>} />
      <Route path="/accounts" element={<RequireOnboarded><Accounts /></RequireOnboarded>} />
      <Route path="/tbills" element={<RequireOnboarded><TBills /></RequireOnboarded>} />
      <Route path="/investments" element={<RequireOnboarded><Investments /></RequireOnboarded>} />
      <Route path="/projects" element={<RequireOnboarded><Projects /></RequireOnboarded>} />
      <Route path="/fees" element={<RequireOnboarded><Fees /></RequireOnboarded>} />
      <Route path="/setup" element={<RequireOnboarded><Setup /></RequireOnboarded>} />
      <Route path="/checkup" element={<RequireOnboarded><CheckUp /></RequireOnboarded>} />
      <Route path="/payday" element={<RequireOnboarded><Payday /></RequireOnboarded>} />
      <Route path="/shared" element={<RequireOnboarded><SharedCosts /></RequireOnboarded>} />
      <Route path="/forecast" element={<RequireOnboarded><Forecast /></RequireOnboarded>} />
      <Route path="/summary" element={<RequireOnboarded><MonthlySummary /></RequireOnboarded>} />
      <Route path="/debts" element={<RequireOnboarded><Debts /></RequireOnboarded>} />
      <Route path="/renewals" element={<RequireOnboarded><Renewals /></RequireOnboarded>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </Suspense>
  );
}
