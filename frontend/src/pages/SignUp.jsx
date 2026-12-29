import { useState } from "react";
import { Button, Input } from "@heroui/react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { post } from "../api";
import { useAuth } from "../auth";

export default function SignUp() {
  const { setMe } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const inviteToken = params.get("invite") || "";
  const [form, setForm] = useState({ full_name: "", email: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const set = (k) => (value) => setForm((f) => ({ ...f, [k]: value }));

  async function onSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const me = await post("/api/auth/signup/", { ...form, invite_token: inviteToken });
      setMe(me);
      // Invited users already belong to a household; everyone else onboards.
      navigate(me.onboarded ? "/" : "/onboarding", { replace: true });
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
          <p className="tagline">{inviteToken ? "Join your household" : "Create your account"}</p>
          {error && <div className="auth-error" role="alert">{error}</div>}
          <form onSubmit={onSubmit}>
            <div className="field">
              <label htmlFor="full_name">Full name</label>
              <Input id="full_name" value={form.full_name} onValueChange={set("full_name")}
                     autoComplete="name" required variant="bordered" />
            </div>
            <div className="field">
              <label htmlFor="email">Email</label>
              <Input id="email" type="email" value={form.email} onValueChange={set("email")}
                     autoComplete="email" required variant="bordered" />
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <Input id="password" type="password" value={form.password} onValueChange={set("password")}
                     autoComplete="new-password" required variant="bordered" />
            </div>
            <Button className="w-full" size="lg" color="primary" radius="full" type="submit" isLoading={busy}>
              {busy ? "Creating..." : inviteToken ? "Join household" : "Create account"}
            </Button>
          </form>
          <div className="auth-links">
            <Link to="/signin">Already have an account? Sign in</Link>
          </div>
        </div>
      </main>
    </div>
  );
}