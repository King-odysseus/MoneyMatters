import { useEffect, useState } from "react";
import {
  Avatar, Button, Card, CardBody, Chip, Input, Select, SelectItem, Tab, Tabs,
} from "@heroui/react";
import { api, get } from "../api";
import { useAuth } from "../auth";
import { PageHead } from "../components/ui";

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];
const ROLES = [["ADMIN", "Admin"], ["MEMBER", "Member"], ["VIEWER", "Viewer"]];

export default function Settings() {
  const { me, refresh } = useAuth();
  const isAdmin = me.profile.permission_role === "ADMIN";
  const canWrite = me.profile.permission_role !== "VIEWER";

  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [hhForm, setHhForm] = useState({ name: "", fiscal: 1 });

  const [pots, setPots] = useState([]);
  const [potName, setPotName] = useState("");

  const [invites, setInvites] = useState([]);
  const [inviteRole, setInviteRole] = useState("MEMBER");
  const [copiedId, setCopiedId] = useState(null);

  useEffect(() => {
    let alive = true;
    Promise.all([get("/api/household/"), get("/api/pots/")])
      .then(([hh, potList]) => {
        if (!alive) return;
        setData(hh);
        setHhForm({
          name: hh.household.name,
          fiscal: hh.household.fiscal_year_start_month,
        });
        setPots(potList.results || potList);
      })
      .catch((e) => alive && setError(e.message));
    if (isAdmin) {
      get("/api/invites/").then((d) => alive && setInvites(d)).catch(() => {});
    }
    return () => { alive = false; };
  }, [isAdmin]);

  async function saveHousehold(e) {
    e.preventDefault();
    setError("");
    try {
      await api("/api/household/", {
        method: "PATCH",
        body: {
          name: hhForm.name,
          fiscal_year_start_month: Number(hhForm.fiscal),
        },
      });
      setData((prev) => ({ ...prev, household: { ...prev.household, name: hhForm.name, fiscal_year_start_month: Number(hhForm.fiscal) } }));
      refresh();
    } catch (err) {
      setError(err.message);
    }
  }

  async function changeRole(member, role) {
    setError("");
    try {
      const updated = await api(`/api/members/${member.id}/`, {
        method: "PATCH",
        body: { permission_role: role },
      });
      setData((prev) => ({
        ...prev,
        members: prev.members.map((m) => (m.id === updated.id ? updated : m)),
      }));
      if (updated.user_id === me.profile.user_id) refresh();
    } catch (err) {
      setError(err.message);
    }
  }

  async function createInvite(e) {
    e.preventDefault();
    setError("");
    try {
      const invite = await api("/api/invites/", {
        method: "POST",
        body: { permission_role: inviteRole },
      });
      setInvites((prev) => [invite, ...prev]);
    } catch (err) {
      setError(err.message);
    }
  }

  async function copyInvite(invite) {
    const link = `${window.location.origin}/invite/${invite.token}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopiedId(invite.id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Clipboard can be blocked; show the link so it can be copied by hand.
      window.prompt("Copy this invite link:", link);
    }
  }

  async function addPot(e) {
    e.preventDefault();
    setError("");
    try {
      const pot = await api("/api/pots/", { method: "POST", body: { name: potName } });
      setPots((prev) => [...prev, pot]);
      setPotName("");
    } catch (err) {
      setError(err.message);
    }
  }

  async function deletePot(id) {
    if (!window.confirm("Delete this pot? Its transactions stay, but the pot disappears from balances.")) return;
    setError("");
    try {
      await api(`/api/pots/${id}/`, { method: "DELETE" });
      setPots((prev) => prev.filter((p) => p.id !== id));
    } catch (err) {
      setError(err.message);
    }
  }

  if (error && !data) return <p className="text-danger" role="alert">{error}</p>;
  if (!data) return <p className="text-default-500">Loading settings...</p>;

  const roleLabel = (v) => ROLES.find(([r]) => r === v)?.[1] || v;
  const roleColor = { ADMIN: "primary", MEMBER: "secondary", VIEWER: "default" };

  return (
    <>
      <PageHead title="Settings" sub="Household name, people, invites and savings pots." />

      {error && <p className="mb-4 text-danger" role="alert">{error}</p>}

      <Tabs aria-label="Settings sections" radius="full" className="mb-3 w-full min-w-0 max-w-full"
        classNames={{ tabList: "flex-nowrap overflow-x-auto", base: "max-w-full" }}>
        <Tab key="home" title="Household">
          <Card shadow="md" radius="lg" className="max-w-2xl">
            <CardBody className="p-5">
              <form onSubmit={saveHousehold} className="flex flex-col gap-4">
                <Input label="Household name" isRequired maxLength={100} value={hhForm.name}
                  isDisabled={!isAdmin} onValueChange={(name) => setHhForm({ ...hhForm, name })} />
                <Select label="Year starts in" disallowEmptySelection selectedKeys={[String(hhForm.fiscal)]}
                  isDisabled={!isAdmin} onSelectionChange={(keys) => setHhForm({ ...hhForm, fiscal: [...keys][0] })}>
                  {MONTH_NAMES.map((name, i) => <SelectItem key={String(i + 1)}>{name}</SelectItem>)}
                </Select>
                {isAdmin
                  ? <Button type="submit" color="primary" radius="full" className="self-start">Save</Button>
                  : <p className="text-xs text-default-500">Only an admin can change household details.</p>}
              </form>
            </CardBody>
          </Card>
        </Tab>

        <Tab key="people" title="People">
          <div className="flex flex-col gap-4">
            <Card shadow="md" radius="lg" className="max-w-2xl">
              <CardBody className="gap-2 p-5">
                {data.members.map((m) => {
                  const isSelf = m.user_id === me.profile.user_id;
                  return (
                    <div key={m.id} className="flex flex-wrap items-center gap-3 rounded-xl px-2 py-2 hover:bg-default-100">
                      <Avatar name={m.initials || m.display_name.slice(0, 2)} color={roleColor[m.permission_role] || "default"} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">{m.display_name}{isSelf && <Chip size="sm" variant="flat" color="primary" className="ml-2">you</Chip>}</p>
                        <p className="truncate text-sm text-default-500">{m.email}</p>
                      </div>
                      {isAdmin && !isSelf ? (
                        <Select size="sm" className="w-36" disallowEmptySelection selectedKeys={[m.permission_role]}
                          onSelectionChange={(keys) => changeRole(m, [...keys][0])}
                          aria-label={`Role for ${m.display_name}`}>
                          {ROLES.map(([v, label]) => <SelectItem key={v}>{label}</SelectItem>)}
                        </Select>
                      ) : (
                        <Chip size="sm" variant="flat" color={roleColor[m.permission_role] || "default"}>{roleLabel(m.permission_role)}</Chip>
                      )}
                    </div>
                  );
                })}
                {isAdmin && <p className="mt-1 text-xs text-default-500">Admins cannot change their own role, so a household always keeps one.</p>}
              </CardBody>
            </Card>

            {isAdmin && (
              <Card shadow="md" radius="lg" className="max-w-2xl">
                <CardBody className="gap-4 p-5">
                  <h2 className="text-lg font-bold">Invite someone</h2>
                  <form onSubmit={createInvite} className="flex flex-wrap items-end gap-3">
                    <Select label="Role for the new member" className="max-w-56" disallowEmptySelection
                      selectedKeys={[inviteRole]} onSelectionChange={(keys) => setInviteRole([...keys][0])}>
                      <SelectItem key="MEMBER">Member</SelectItem>
                      <SelectItem key="VIEWER">Viewer</SelectItem>
                      <SelectItem key="ADMIN">Admin</SelectItem>
                    </Select>
                    <Button type="submit" color="primary" radius="full">Create invite link</Button>
                  </form>
                  {invites.length === 0 ? (
                    <p className="text-sm text-default-500">No invites yet. Create a link and share it with the person you want to join.</p>
                  ) : (
                    <div className="flex flex-col gap-1">
                      {invites.map((inv) => {
                        const expired = new Date(inv.expires_at) < new Date();
                        return (
                          <div key={inv.id} className="flex flex-wrap items-center gap-3 rounded-xl px-2 py-2 hover:bg-default-100">
                            <Chip size="sm" variant="flat" color={expired ? "danger" : "primary"}>{roleLabel(inv.permission_role)}</Chip>
                            <span className="flex-1 text-sm text-default-500">
                              {expired ? "expired" : "expires"} {new Date(inv.expires_at).toLocaleDateString()}
                            </span>
                            <Button size="sm" variant="flat" radius="full" onPress={() => copyInvite(inv)}>
                              {copiedId === inv.id ? "Copied" : "Copy link"}
                            </Button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </CardBody>
              </Card>
            )}
          </div>
        </Tab>

        <Tab key="pots" title="Savings pots">
          <Card shadow="md" radius="lg" className="max-w-2xl">
            <CardBody className="gap-4 p-5">
              {canWrite && (
                <form onSubmit={addPot} className="flex flex-wrap items-end gap-3">
                  <Input label="New pot name" placeholder="e.g. Holiday" isRequired maxLength={80}
                    className="min-w-0 flex-1" value={potName} onValueChange={setPotName} />
                  <Button type="submit" color="primary" radius="full">Add pot</Button>
                </form>
              )}
              {pots.length === 0 ? (
                <p className="text-sm text-default-500">No pots yet.</p>
              ) : (
                <div className="flex flex-col gap-1">
                  {pots.map((p) => (
                    <div key={p.id} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-default-100">
                      <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: p.color }} />
                      <span className="flex-1 font-semibold">{p.name}</span>
                      {canWrite && (
                        <Button size="sm" color="danger" variant="flat" radius="full" onPress={() => deletePot(p.id)}>Delete</Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardBody>
          </Card>
        </Tab>
      </Tabs>
    </>
  );
}
