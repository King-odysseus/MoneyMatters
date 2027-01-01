import { useEffect, useState } from "react";
import { Button, Input } from "@heroui/react";
import { useLocation, useNavigate } from "react-router-dom";
import { get } from "../api";
import { useAuth } from "../auth";
import AuthLayout, { PasswordInput } from "../components/AuthLayout";
import { AppLink, ErrorNote } from "../components/ui";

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
    <AuthLayout
      title="Welcome back"
      subtitle="Sign in to your household."
      footer={signupOpen && (
        <div className="mt-6 text-center text-sm text-(--muted)">
          <AppLink to="/signup" className="font-medium text-primary">Create an account</AppLink>
        </div>
      )}
    >
      <ErrorNote message={error} />
      <form onSubmit={onSubmit} className="flex flex-col gap-5">
        <Input id="email" label="Email" type="email" value={email} autoComplete="email"
               onValueChange={setEmail} required variant="faded" />
        <div>
          <PasswordInput id="password" value={password} onValueChange={setPassword}
                         autoComplete="current-password" />
          {/* The recovery link stays tight under the field it relates to. */}
          <div className="mt-1.5 flex justify-end">
            <AppLink to="/forgot-password" className="text-sm font-medium text-primary">Forgot password?</AppLink>
          </div>
        </div>
        <Button className="w-full" size="lg" color="primary" radius="full" type="submit" isLoading={busy}>
          {busy ? "Signing in..." : "Sign in"}
        </Button>
      </form>
    </AuthLayout>
  );
}