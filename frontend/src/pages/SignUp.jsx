import { useEffect, useState } from "react";
import { Button, Input } from "@heroui/react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { get, post } from "../api";
import { useAuth } from "../auth";
import AuthLayout, { PasswordInput } from "../components/AuthLayout";

export default function SignUp() {
  const { setMe } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const inviteToken = params.get("invite") || "";
  const [form, setForm] = useState({ full_name: "", email: "", password: "", confirm: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Invited people always get the form. Everyone else must check whether
  // signup is open: once a household exists the server refuses new signups
  // and the honest answer is "ask an admin for an invite", not a dead form.
  const [signupOpen, setSignupOpen] = useState(true);
  useEffect(() => {
    if (inviteToken) return;
    get("/api/auth/status/")
      .then((s) => setSignupOpen(Boolean(s.signup_open)))
      // Status unavailable: keep the form; the server still refuses if closed.
      .catch(() => setSignupOpen(true));
  }, [inviteToken]);

  const set = (k) => (value) => setForm((f) => ({ ...f, [k]: value }));
  // Compared as typed: an empty confirm is simply not filled in yet.
  const mismatched = form.confirm !== "" && form.confirm !== form.password;

  async function onSubmit(e) {
    e.preventDefault();
    // Guard clause: never send a pair the screen already says does not match.
    if (mismatched) return;
    setBusy(true);
    setError("");
    try {
      // Only the fields the server knows: `confirm` never leaves the page.
      const me = await post("/api/auth/signup/", {
        full_name: form.full_name, email: form.email, password: form.password,
        invite_token: inviteToken,
      });
      setMe(me);
      // Invited users already belong to a household; everyone else onboards.
      navigate(me.onboarded ? "/" : "/onboarding", { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const footer = (
    <div className="mt-4 text-sm text-(--muted)">
      <Link to="/signin" className="text-primary">Already have an account? Sign in</Link>
    </div>
  );

  // Signup closed and no invite: say who can help instead of showing a
  // form whose submit the server would refuse.
  if (!inviteToken && !signupOpen) {
    return (
      <AuthLayout title="Create your account" subtitle="New people join by invite.">
        <p className="text-sm text-(--muted)">
          This household already exists, so new accounts are by invite from a
          household admin. Ask them for an invite link, or sign in if you
          already have an account.
        </p>
        {footer}
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title={inviteToken ? "Join your household" : "Create your account"}
      subtitle={inviteToken
        ? "You have an invite, so this household is expecting you."
        : "A few details and you are in."}
      footer={footer}
    >
      {error && <div className="auth-error" role="alert">{error}</div>}
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <div>
          <Input id="full_name" label="Full name" value={form.full_name} onValueChange={set("full_name")}
                 autoComplete="name" required variant="bordered" />
        </div>
        <div>
          <Input id="email" label="Email" type="email" value={form.email} onValueChange={set("email")}
                 autoComplete="email" required variant="bordered" />
        </div>
        <div>
          <PasswordInput id="password" value={form.password} onValueChange={set("password")}
                         autoComplete="new-password" />
          <p className="mt-1 text-xs text-(--muted)">At least 8 characters. Avoid common words.</p>
        </div>
        <div>
          <PasswordInput id="confirm" label="Confirm password" value={form.confirm}
                         onValueChange={set("confirm")} autoComplete="new-password" />
          {mismatched && (
            <p className="mt-1 text-sm text-(--red)">The passwords do not match.</p>
          )}
        </div>
        <Button className="w-full" size="lg" color="primary" radius="full" type="submit" isLoading={busy}
                isDisabled={mismatched}>
          {busy ? "Creating..." : inviteToken ? "Join household" : "Create account"}
        </Button>
      </form>
    </AuthLayout>
  );
}