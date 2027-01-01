import { useEffect, useState } from "react";
import { Button, Input, Radio, RadioGroup } from "@heroui/react";
import { Link, useNavigate } from "react-router-dom";
import { get, post } from "../api";
import { useAuth } from "../auth";
import AuthLayout, { PasswordInput } from "../components/AuthLayout";

// Password recovery without email: the reset happens right here on the
// computer that runs MoneyMatters. The server says which accounts exist;
// the person picks one and sets a new password, and is signed in on success.
export default function ForgotPassword() {
  const { setMe } = useAuth();
  const navigate = useNavigate();
  // null while /api/auth/local-reset/ is in flight.
  const [status, setStatus] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    get("/api/auth/local-reset/")
      .then((s) => {
        setStatus(s);
        // One account means one obvious choice: preselect it.
        if (s.allowed && s.accounts.length === 1) setEmail(s.accounts[0]);
      })
      .catch((e) => setLoadError(e.message));
  }, []);

  // Compared as typed: an empty confirm is simply not filled in yet.
  const mismatched = confirm !== "" && confirm !== password;

  const needsCode = status?.needs_code?.includes(email) ?? false;

  async function onSubmit(e) {
    e.preventDefault();
    // Guard clauses: no point sending what the screen already refuses.
    if (!email || mismatched) return;
    setBusy(true);
    setError("");
    try {
      // Same "me" payload as sign-in, so the person lands signed in.
      const me = await post("/api/auth/local-reset/", { email, new_password: password, ...(needsCode && { recovery_code: code }) });
      setMe(me);
      navigate(me.onboarded ? "/" : "/onboarding", { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const footer = (
    <div className="mt-6 text-center text-sm text-(--muted)">
      <Link to="/signin" className="font-medium text-primary">Back to sign in</Link>
    </div>
  );

  let body;
  if (loadError) {
    body = (
      <>
        <div className="auth-error" role="alert">{loadError}</div>
        <p className="text-sm text-(--muted)">Password recovery could not be checked just now. Try again, or go back to sign in.</p>
      </>
    );
  } else if (!status) {
    body = <p className="text-sm text-(--muted)">Checking...</p>;
  } else if (!status.allowed) {
    // Opened from a phone or another machine: the accounts live on this one.
    body = (
      <div className="flex flex-col gap-3 text-sm text-(--muted)">
        <p>Do this on the computer that runs MoneyMatters. The accounts and their passwords live there, not in the cloud.</p>
        <p>If someone else in the household is an admin, they can set a new password for you in Settings, under People.</p>
      </div>
    );
  } else if (status.accounts.length === 0) {
    body = (
      <div className="flex flex-col gap-3 text-sm text-(--muted)">
        <p>There are no accounts on this computer yet.</p>
        <p><Link to="/signup" className="text-primary">Create an account</Link> to get started.</p>
      </div>
    );
  } else {
    body = (
      <>
        {error && <div className="auth-error" role="alert">{error}</div>}
        <form onSubmit={onSubmit} className="flex flex-col gap-5">
          <RadioGroup
            label="Account"
            value={email}
            onValueChange={setEmail}
            errorMessage={email ? "" : "Choose the account to reset."}
            className="w-full gap-3"
          >
            {/* Each account is a selectable rounded row: soft grey fill,
                blue tint when picked, long emails wrap instead of clipping.
                The base label ships max-w-fit p-2 -m-2, so the row resets
                the fit cap and the negative margin to become a true row. */}
            {status.accounts.map((account) => (
              <Radio
                key={account}
                value={account}
                className="m-0 w-full max-w-full items-center gap-3 rounded-2xl bg-(--surface-2) px-4 py-3 text-sm font-medium text-(--text) transition-colors data-[selected=true]:bg-primary/10"
                classNames={{ wrapper: "border-(--muted) group-data-[selected=true]:border-primary" }}
              >
                <span className="min-w-0 break-all text-left">{account}</span>
              </Radio>
            ))}
          </RadioGroup>
          {needsCode && (
            <Input label="Recovery code" value={code} onValueChange={setCode} autoComplete="off"
                   description="The code you saved when you set it up. If it is lost, use the Reset password tool in the Start menu." />
          )}
          <div>
            <PasswordInput id="password" label="New password" value={password} onValueChange={setPassword}
                           autoComplete="new-password" />
            <p className="mt-1 text-xs text-(--muted)">At least 8 characters. Avoid common words.</p>
          </div>
          <div>
            <PasswordInput id="confirm" label="Confirm new password" value={confirm} onValueChange={setConfirm}
                           autoComplete="new-password" />
            {mismatched && (
              <p className="mt-1 text-sm text-(--red)">The passwords do not match.</p>
            )}
          </div>
          <Button className="w-full" size="lg" color="primary" radius="full" type="submit" isLoading={busy}
                  isDisabled={!email || mismatched}>
            {busy ? "Setting..." : "Set new password and sign in"}
          </Button>
        </form>
      </>
    );
  }

  return (
    <AuthLayout
      title="Forgot your password?"
      subtitle={
        status && status.allowed && status.accounts.length > 0
          ? "Set a new password. No email needed."
          : "MoneyMatters never sends email, so a new password is set right here."
      }
      footer={footer}
    >
      {body}
    </AuthLayout>
  );
}
