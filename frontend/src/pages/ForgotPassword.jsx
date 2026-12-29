import { Link } from "react-router-dom";

export default function ForgotPassword() {
  return (
    <div className="shell">
      <main className="auth-main">
        <div className="card auth-card">
          <div className="brand">Money<span>Matters</span></div>
          <p className="tagline">Reset your password</p>
          <p>MoneyMatters does not send email, so there is no reset link.</p>
          <p>Ask a household admin to set a new password for you in Settings, under People.</p>
          <p>
            If you are the only admin, go to the computer that runs MoneyMatters and
            double-click <strong>Reset password</strong> in the MoneyMatters folder.
          </p>
          <div className="auth-links">
            <Link to="/signin">Back to sign in</Link>
          </div>
        </div>
      </main>
    </div>
  );
}
