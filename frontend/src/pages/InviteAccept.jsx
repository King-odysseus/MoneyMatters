import { useEffect, useState } from "react";
import { Button, Input } from "@heroui/react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { get, post } from "../api";
import { useAuth } from "../auth";
import AuthLayout, { PasswordInput } from "../components/AuthLayout";

// /invite/:token - the link an admin shares. Shows which household you are
// joining, then collects your details and creates the account.
export default function InviteAccept() {
  const { token } = useParams();
  const { setMe } = useAuth();
  const navigate = useNavigate();
  const [invite, setInvite] = useState(null);
  const [form, setForm] = useState({ full_name: "", email: "", password: "", confirm: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    get("/api/invites/lookup/", { token })
      .then(setInvite)
      .catch((e) => setInvite({ valid: false, detail: e.message }));
  }, [token]);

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
      const me = await post("/api/invites/accept/", {
        token, full_name: form.full_name, email: form.email, password: form.password,
      });
      setMe(me);
      navigate("/", { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <AuthLayout
      title="Join your household"
      subtitle={!invite ? "Checking your invite..." : invite.valid
        ? `You have been invited to join ${invite.household_name} as ${invite.permission_role.toLowerCase()}.`
        : "That invite did not work out."}
      footer={!invite || !invite.valid ? (
        <div className="mt-4 text-sm text-(--muted)">
          <Link to="/signin" className="text-primary">Go to sign in</Link>
        </div>
      ) : null}
    >
      {!invite ? (
        <p className="text-sm text-(--muted)">One moment while we check the link.</p>
      ) : !invite.valid ? (
        <div className="auth-error" role="alert">{invite.detail}</div>
      ) : (
        <>
          {error && <div className="auth-error" role="alert">{error}</div>}
          <form onSubmit={onSubmit} className="flex flex-col gap-4">
            <div>
              <Input id="full_name" label="Full name" value={form.full_name} onValueChange={set("full_name")} required variant="bordered" />
            </div>
            <div>
              <Input id="email" label="Email" type="email" value={form.email} onValueChange={set("email")} required variant="bordered" />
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
              {busy ? "Joining..." : "Join household"}
            </Button>
          </form>
        </>
      )}
    </AuthLayout>
  );
}