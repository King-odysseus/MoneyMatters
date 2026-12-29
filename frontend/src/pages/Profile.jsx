import { useEffect, useRef, useState } from "react";
import { Button, Input, Select, SelectItem } from "@heroui/react";
import { api, get } from "../api";
import { useAuth } from "../auth";

const ROLES = [["MEMBER", "Member"], ["VIEWER", "Viewer"], ["ADMIN", "Admin"]];

function roleLabel(value) {
  const match = ROLES.find(([v]) => v === value);
  return match ? match[1] : value;
}

export default function Profile() {
  const { me, refresh } = useAuth();
  const [fullName, setFullName] = useState(me.profile.full_name || "");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    setError("");
    setSaved(false);
    try {
      await api("/api/me/profile/", { method: "PATCH", body: { full_name: fullName } });
      await refresh();
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  const p = me.profile;
  const household = me.household;
  const isAdmin = p.permission_role === "ADMIN";

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Your profile</h1>
          <p className="sub">How your name shows up across the household.</p>
        </div>
      </div>

      {error && <div className="auth-error" role="alert">{error}</div>}
      {saved && <div className="auth-success" role="status">Profile saved.</div>}

      <div className="card">
        <form onSubmit={save}>
          <div className="field">
            <label htmlFor="pf-name">Full name</label>
            <Input id="pf-name" required maxLength={120} value={fullName}
              onValueChange={setFullName} variant="bordered" />
          </div>
          <Button type="submit" color="primary" radius="full" isLoading={saving}
            isDisabled={fullName.trim() === p.full_name}>
            {saving ? "Saving..." : "Save"}
          </Button>
        </form>
      </div>

      <div className="card">
        <div className="card-head"><h2>Account details</h2></div>
        <dl className="detail-list">
          <div><dt>Email</dt><dd>{p.email}</dd></div>
          <div><dt>Household</dt><dd>{household ? household.name : "None yet"}</dd></div>
          <div><dt>Role</dt><dd>
            <span className="badge">{roleLabel(p.permission_role)}</span>
          </dd></div>
          <div><dt>Joined</dt><dd>{new Date(p.joined).toLocaleDateString()}</dd></div>
        </dl>
      </div>

      {isAdmin && <PeopleCard />}
      {isAdmin && <SyncCard />}
    </>
  );
}

/**
 * Admin hub for the offline flow: create accounts and edit sign-in
 * credentials directly. There are no invite emails in this build, so the
 * admin sets each person's email and initial password and shares them in
 * person (or via the database backup on the other computer).
 */
function PeopleCard() {
  const [members, setMembers] = useState(null);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [addForm, setAddForm] = useState({ full_name: "", email: "", password: "", role: "MEMBER" });
  // Which member's "Reset credentials" form is open, if any.
  const [resettingId, setResettingId] = useState(null);
  const [credForm, setCredForm] = useState({ email: "", password: "" });
  const [busy, setBusy] = useState(false);
  // Which member's credential save is in flight, so only that row spins.
  const [savingId, setSavingId] = useState(null);

  const load = () => get("/api/household/").then((d) => setMembers(d.members)).catch(() => {});
  // Reload once on mount; a stale list after a change would show old emails.
  useEffect(() => { load(); }, []);

  async function addPerson(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/api/members/", {
        method: "POST",
        body: { ...addForm, full_name: addForm.full_name.trim(), email: addForm.email.trim() },
      });
      setAdding(false);
      setAddForm({ full_name: "", email: "", password: "", role: "MEMBER" });
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveCredentials(e) {
    e.preventDefault();
    setBusy(true);
    setSavingId(resettingId);
    setError("");
    try {
      const body = {};
      if (credForm.email.trim()) body.email = credForm.email.trim();
      if (credForm.password) body.password = credForm.password;
      await api(`/api/members/${resettingId}/credentials/`, { method: "PATCH", body });
      setResettingId(null);
      setCredForm({ email: "", password: "" });
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
      setSavingId(null);
    }
  }

  return (
    <div className="card">
      <div className="card-head">
        <h2>People with access</h2>
        <Button radius="full" color="primary" size="sm"
          onPress={() => { setAdding(true); setError(""); }}>
          Add a person
        </Button>
      </div>

      {error && <div className="auth-error" role="alert">{error}</div>}

      {adding && (
        <form onSubmit={addPerson} className="subform">
          {/* Own heading row so the Cancel button lines up with the card
              head's "Add a person" button instead of floating mid-grid. */}
          <div className="subform-head">
            <h3>Add a person</h3>
            <Button size="sm" radius="full" variant="light" type="button"
              onPress={() => setAdding(false)}>
              Cancel
            </Button>
          </div>
          <div className="form-grid">
          <div className="field">
            <label htmlFor="new-name">Full name</label>
            <Input id="new-name" required maxLength={120} value={addForm.full_name}
              onValueChange={(v) => setAddForm({ ...addForm, full_name: v })} variant="bordered" />
          </div>
          <div className="field">
            <label htmlFor="new-email">Sign-in email</label>
            <Input id="new-email" required type="email" value={addForm.email}
              onValueChange={(v) => setAddForm({ ...addForm, email: v })} variant="bordered" />
          </div>
          <div className="field">
            <label htmlFor="new-pass">Initial password</label>
            <Input id="new-pass" required type="password" value={addForm.password}
              onValueChange={(v) => setAddForm({ ...addForm, password: v })} variant="bordered" />
          </div>
          <div className="field">
            <label>Role</label>
            <Select aria-label="Role" selectedKeys={[addForm.role]}
              onSelectionChange={(keys) => setAddForm({ ...addForm, role: [...keys][0] })}>
              {ROLES.map(([v, label]) => <SelectItem key={v}>{label}</SelectItem>)}
            </Select>
          </div>
          <div className="field">
            <Button type="submit" color="primary" radius="full" isLoading={busy}>
              Create account
            </Button>
          </div>
          </div>
        </form>
      )}

      {!members ? (
        <p className="sub">Loading people...</p>
      ) : (
        <ul className="invite-list">
          {members.map((m) => (
            <li key={m.id}>
              <span>{m.display_name}</span>
              <span className="invite-meta">{m.email} &middot; {roleLabel(m.permission_role)}</span>
              <span className="invite-actions">
                <Button size="sm" radius="full" variant="flat"
                  isDisabled={busy} isLoading={savingId === m.id}
                  onPress={() => {
                    setResettingId(resettingId === m.id ? null : m.id);
                    setCredForm({ email: m.email, password: "" });
                    setError("");
                  }}>
                  {resettingId === m.id ? "Cancel" : "Reset credentials"}
                </Button>
              </span>
              {resettingId === m.id && (
                <form onSubmit={saveCredentials} className="form-grid tight member-cred-form">
                  <div className="field">
                    <label htmlFor={`email-${m.id}`}>Sign-in email</label>
                    <Input id={`email-${m.id}`} type="email" value={credForm.email}
                      onValueChange={(v) => setCredForm({ ...credForm, email: v })} variant="bordered" />
                  </div>
                  <div className="field">
                    <label htmlFor={`pass-${m.id}`}>New password (leave blank to keep)</label>
                    <Input id={`pass-${m.id}`} type="password" value={credForm.password}
                      onValueChange={(v) => setCredForm({ ...credForm, password: v })} variant="bordered" />
                  </div>
                  <div className="field">
                    <Button type="submit" color="primary" radius="full" isLoading={busy}
                      isDisabled={!credForm.email.trim() && !credForm.password}>
                      Save
                    </Button>
                  </div>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Offline sync: the whole app is one SQLite file, so moving that file
 * between computers moves every user and every record. Download copies it
 * out; Restore replaces the local copy with an uploaded one.
 */
function SyncCard() {
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const inputRef = useRef(null);

  async function restore(e) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const body = new FormData();
      body.append("file", file);
      const result = await api("/api/sync/restore/", { method: "POST", body });
      setMessage(result.detail || "Database restored.");
      setFile(null);
      if (inputRef.current) inputRef.current.value = "";
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <div className="card-head"><h2>Sync this computer</h2></div>
      {/* marginBottom separates the explainer text from the button row below:
          the universal reset zeroes paragraph margins, so without it the
          buttons sit flush against the last line of text. */}
      <p className="sub" style={{ marginBottom: "var(--sp-4)" }}>
        The whole household lives in one database file. Download a backup,
        copy it to the other computer, and restore it there to make both
        machines identical. A safety copy of the current database is kept
        before every restore.
      </p>

      {message && <div className="auth-success" role="status">{message}</div>}
      {error && <div className="auth-error" role="alert">{error}</div>}

      <div className="form-inline">
        <Button radius="full" color="primary" variant="flat"
          onPress={() => { window.location.href = "/api/sync/backup/"; }}>
          Download a backup
        </Button>
        <form onSubmit={restore} className="form-inline">
          {/* The native file input is hidden: the styled button drives it,
              and the chosen file's name shows next to it, so the whole row
              is pill buttons on one baseline instead of a raw browser
              control among them. */}
          <input ref={inputRef} type="file" accept=".sqlite3,.db,.sqlite"
            className="file-input-hidden" tabIndex={-1} aria-hidden="true"
            onChange={(e) => setFile(e.target.files[0] || null)} />
          <Button type="button" radius="full" variant="bordered"
            isDisabled={busy}
            onPress={() => inputRef.current && inputRef.current.click()}>
            Choose backup file
          </Button>
          {file && <span className="file-name">{file.name}</span>}
          <Button type="submit" radius="full" color="primary" isLoading={busy}
            isDisabled={!file || busy}>
            Restore a backup
          </Button>
        </form>
      </div>
    </div>
  );
}