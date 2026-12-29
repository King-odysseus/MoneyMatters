import { useState } from "react";
import { Button, Input } from "@heroui/react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { post } from "../api";

export default function ResetPassword() {
  const { uid, token } = useParams();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await post("/api/auth/password-reset/confirm/", { uid, token, new_password: password });
      navigate("/signin", { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="shell">
      <main className="auth-main">
        <div className="card auth-card">
          <div className="brand">Money<span>Matters</span></div>
          <p className="tagline">Choose a new password</p>
          {error && <div className="auth-error" role="alert">{error}</div>}
          <form onSubmit={onSubmit}>
            <div className="field">
              <label htmlFor="password">New password</label>
              <Input id="password" type="password" value={password} onValueChange={setPassword}
                     autoComplete="new-password" required variant="bordered" />
            </div>
            <Button className="w-full" size="lg" color="primary" radius="full" type="submit" isLoading={busy}>
              {busy ? "Saving..." : "Set new password"}
            </Button>
          </form>
          <div className="auth-links">
            <Link to="/signin">Back to sign in</Link>
          </div>
        </div>
      </main>
    </div>
  );
}