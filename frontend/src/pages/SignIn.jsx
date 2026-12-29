import { useEffect, useState } from "react";
import { Button, Input } from "@heroui/react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { get } from "../api";
import { useAuth } from "../auth";

export default function SignIn() {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Once a household exists, new people join by invite, so the link is hidden.
  const [signupOpen, setSignupOpen] = useState(false);
  useEffect(() => {
    get("/api/auth/status/").then((s) => setSignupOpen(s.signup_open)).catch(() => setSignupOpen(true));
  }, []);

  const dest = location.state?.from?.pathname || "/";

  async function onSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await signIn(email, password);
      navigate(dest, { replace: true });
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
          <p className="tagline">Sign in to your household</p>
          {error && <div className="auth-error" role="alert">{error}</div>}
          <form onSubmit={onSubmit}>
            <div className="field">
              <label htmlFor="email">Email</label>
              <Input id="email" type="email" value={email} autoComplete="email"
                     onValueChange={setEmail} required variant="bordered" />
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <Input id="password" type="password" value={password} autoComplete="current-password"
                     onValueChange={setPassword} required variant="bordered" />
            </div>
            <Button className="w-full" size="lg" color="primary" radius="full" type="submit" isLoading={busy}>
              {busy ? "Signing in..." : "Sign in"}
            </Button>
          </form>
          <div className="auth-links">
            <Link to="/forgot-password">Forgot password?</Link>
            {signupOpen && <Link to="/signup">Create an account</Link>}
          </div>
        </div>
      </main>
    </div>
  );
}