import { useState } from "react";
import { Button, Input } from "@heroui/react";
import { Link } from "react-router-dom";
import { post } from "../api";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await post("/api/auth/password-reset/", { email });
      setMessage(res.detail);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="shell">
      <main className="auth-main">
        <div className="card auth-card">
          <div className="brand">Money<span>Matters</span></div>
          <p className="tagline">Reset your password</p>
          {error && <div className="auth-error" role="alert">{error}</div>}
          {message && <div className="auth-success" role="status">{message}</div>}
          <form onSubmit={onSubmit}>
            <div className="field">
              <label htmlFor="email">Email</label>
              <Input id="email" type="email" value={email} onValueChange={setEmail} required variant="bordered" />
            </div>
            <Button className="w-full" size="lg" color="primary" radius="full" type="submit" isLoading={busy}>
              {busy ? "Sending..." : "Send reset link"}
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