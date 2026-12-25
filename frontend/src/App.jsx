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
import Configuration from "./pages/Configuration";
import Income from "./pages/Income";
import Pots from "./pages/Pots";
import Profile from "./pages/Profile";
import ResetPassword from "./pages/ResetPassword";
import Settings from "./pages/Settings";
import SignIn from "./pages/SignIn";
import SignUp from "./pages/SignUp";
import Transactions from "./pages/Transactions";
import MockupGap from "./pages/MockupGap";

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
      <Route path="/expenses" element={<RequireOnboarded><Expenses /></RequireOnboarded>} />
      <Route path="/bills" element={<RequireOnboarded><Expenses /></RequireOnboarded>} />
      <Route path="/income" element={<RequireOnboarded><Income /></RequireOnboarded>} />
      <Route path="/budgets" element={<RequireOnboarded><Budgets /></RequireOnboarded>} />
      <Route path="/pots" element={<RequireOnboarded><Pots /></RequireOnboarded>} />
      <Route path="/transactions" element={<RequireOnboarded><Transactions /></RequireOnboarded>} />
      <Route path="/mortgage" element={<RequireOnboarded><Mortgage /></RequireOnboarded>} />
      <Route path="/configuration" element={<RequireOnboarded><Configuration /></RequireOnboarded>} />
      <Route path="/settings" element={<RequireOnboarded><Settings /></RequireOnboarded>} />
      <Route path="/profile" element={<RequireOnboarded><Profile /></RequireOnboarded>} />
      <Route path="/assistant" element={<RequireOnboarded><MockupGap
        title="Assistant"
        description="Optional help with understanding and recording household money."
        backend="A consented assistant service, conversation storage policy and approval endpoint are required."
        nextStep="The settings page already keeps assistant configuration separate from financial records."
      /></RequireOnboarded>} />
      <Route path="/challenge" element={<RequireOnboarded><MockupGap
        title="Savings challenge"
        description="Track weekly savings progress for each household member."
        backend="Challenge and week models, completion permissions and reset-for-year behaviour are required."
        nextStep="Pots are live today; use them for real savings balances while the challenge model is built."
      /></RequireOnboarded>} />
      <Route path="/yearend" element={<RequireOnboarded><MockupGap
        title="Year close-out"
        description="Review and carry forward a completed financial year."
        backend="A close-out record, read-only closed-year rules and carry-forward transaction must be added."
        nextStep="The live ledger remains editable and is the source of truth until close-out is implemented."
      /></RequireOnboarded>} />
      <Route path="/accounts" element={<RequireOnboarded><MockupGap
        title="Accounts"
        description="Record opening balances and track what the household owns and owes."
        backend="Household-scoped account, liability and opening-balance models are required."
        nextStep="Mortgage and pots are already separate live modules and remain available in the sidebar."
      /></RequireOnboarded>} />
      <Route path="/tbills" element={<RequireOnboarded><MockupGap
        title="T-Bills"
        description="Track treasury bill purchases, maturities and returns."
        backend="A treasury-bill model, portfolio permissions, maturity calculations and FX conversion endpoint are required."
        nextStep="No investment values are displayed until they can be stored and calculated on the server."
      /></RequireOnboarded>} />
      <Route path="/investments" element={<RequireOnboarded><MockupGap
        title="Investments"
        description="Plan investments and record returns."
        backend="Investment roadmap and returns models, plus household-scoped CRUD endpoints, are required."
        nextStep="This route is present so the module cannot disappear from navigation while its data layer is built."
      /></RequireOnboarded>} />
      <Route path="/projects" element={<RequireOnboarded><MockupGap
        title="Property and projects"
        description="Track projects, instalments and payment progress."
        backend="Project and instalment models with paid-state transactions are required."
        nextStep="Do not use the static mockup figures as household records."
      /></RequireOnboarded>} />
      <Route path="/fees" element={<RequireOnboarded><MockupGap
        title="Fees"
        description="Track fee balances and payment history for each person."
        backend="Fee and fee-payment models, currency conversion and payment history endpoints are required."
        nextStep="The live transaction log remains available for general payments."
      /></RequireOnboarded>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
