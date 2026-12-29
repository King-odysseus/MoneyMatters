import { useEffect, useState } from "react";
import { Button, Input } from "@heroui/react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { get, post } from "../api";
import { useAuth } from "../auth";

// /invite/:token - the link an admin shares. Shows which household you are
// joining, then collects your details and creates the account.
export default function InviteAccept() {
  const { token } = useParams();
  const { setMe } = useAuth();
  const navigate = useNavigate();
  const [invite, setInvite] = useState(null);
  const [form, setForm] = useState({ full_name: "", email: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    get("/api/invites/lookup/", { token })
      .then(setInvite)
      .catch((e) => setInvite({ valid: false, detail: e.message }));
  }, [token]);

  const set = (k) => (value) => setForm((f) => ({ ...f, [k]: value }));

  async function onSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const me = await post("/api/invites/accept/", { token, ...form });
      setMe(me);
      navigate("/", { replace: true });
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
          {!invite ? (
            <p className="tagline">Checking your invite...</p>
          ) : !invite.valid ? (
            <>
              <div className="auth-error" role="alert">{invite.detail}</div>
              <div className="auth-links"><Link to="/signin">Go to sign in</Link></div>
            </>
          ) : (
            <>
              <p className="tagline">
                Join <strong>{invite.household_name}</strong> as {invite.permission_role.toLowerCase()}
              </p>
              {error && <div className="auth-error" role="alert">{error}</div>}
              <form onSubmit={onSubmit}>
                <div className="field">
                  <label htmlFor="full_name">Full name</label>
                  <Input id="full_name" value={form.full_name} onValueChange={set("full_name")} required variant="bordered" />
                </div>
                <div className="field">
                  <label htmlFor="email">Email</label>
                  <Input id="email" type="email" value={form.email} onValueChange={set("email")} required variant="bordered" />
                </div>
                <div className="field">
                  <label htmlFor="password">Password</label>
                  <Input id="password" type="password" value={form.password} onValueChange={set("password")}
                         autoComplete="new-password" required variant="bordered" />
                </div>
                <Button className="w-full" size="lg" color="primary" radius="full" type="submit" isLoading={busy}>
                  {busy ? "Joining..." : "Join household"}
                </Button>
              </form>
            </>
          )}
        </div>
      </main>
    </div>
  );
}