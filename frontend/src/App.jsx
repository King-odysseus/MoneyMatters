import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import Shell from "./components/Shell";
import { useAuth } from "./auth";
import Dashboard from "./pages/Dashboard";
import Expenses from "./pages/Expenses";
import ForgotPassword from "./pages/ForgotPassword";
import InviteAccept from "./pages/InviteAccept";
import Ledger from "./pages/Ledger";
import Mortgage from "./pages/Mortgage";
import Onboarding from "./pages/Onboarding";
import Budgets from "./pages/Budgets";
import Calendar from "./pages/Calendar";
import History from "./pages/History";
import ImportExport from "./pages/ImportExport";
import NetWorth from "./pages/NetWorth";
import Reports from "./pages/Reports";
import Income from "./pages/Income";
import Pots from "./pages/Pots";
import ResetPassword from "./pages/ResetPassword";
import Settings from "./pages/Settings";
import SignIn from "./pages/SignIn";
import SignUp from "./pages/SignUp";
import Transactions, { LiveExpenses } from "./pages/Transactions";
import { Accounts, Assistant, Challenge, Fees, Investments, Projects, TBills, YearEnd } from "./pages/FeatureScreens";

function Loading() {
  return (
    <div className="auth-main">
      <div className="note">Loading...</div>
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
  return <Shell>{children}</Shell>;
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
      <Route path="/reset/:uid/:token" element={<ResetPassword />} />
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
      <Route path="/challenge" element={<RequireOnboarded><Challenge /></RequireOnboarded>} />
      <Route path="/yearend" element={<RequireOnboarded><YearEnd /></RequireOnboarded>} />
      <Route path="/accounts" element={<RequireOnboarded><Accounts /></RequireOnboarded>} />
      <Route path="/tbills" element={<RequireOnboarded><TBills /></RequireOnboarded>} />
      <Route path="/investments" element={<RequireOnboarded><Investments /></RequireOnboarded>} />
      <Route path="/projects" element={<RequireOnboarded><Projects /></RequireOnboarded>} />
      <Route path="/fees" element={<RequireOnboarded><Fees /></RequireOnboarded>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
