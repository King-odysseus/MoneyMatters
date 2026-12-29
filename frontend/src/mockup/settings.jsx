import React, { useState } from "react";
import {
  Avatar, Button, Card, CardBody, Input, Select, SelectItem, Switch, Tab, Tabs,
} from "@heroui/react";
import { ImportTemplate, PageHead } from "./ui";

const PEOPLE = [["Sam", "Admin, that is you", "primary"], ["Alex", "Member", "secondary"], ["Jo", "Viewer, can look but not change", "default"]];

export function Settings() {
  const [ai, setAi] = useState(false);
  return (
    <>
      {/* min-w-0 and overflow-hidden here so this screen's own header can never
          widen the page: inside the shell's narrow content column the title text
          would otherwise spill past the right edge and cause horizontal scroll. */}
      <div className="min-w-0 overflow-hidden">
        <PageHead title="Settings" sub="General app settings. Budgets, pots, fees and labels are added on their own pages." />
      </div>
      <Tabs aria-label="Settings sections" radius="full" className="mb-3 w-full min-w-0 max-w-full" classNames={{ tabList: "flex-nowrap overflow-x-auto", base: "max-w-full" }}>
        <Tab key="profile" title="Profile">
          <Card shadow="md" radius="lg" className="max-w-2xl"><CardBody className="gap-4 p-5">
            <Input label="Your name" defaultValue="Sam Ali" />
            <Input label="Email" type="email" defaultValue="sam@example.com" />
            <Input label="Role" defaultValue="Admin, full access" isReadOnly description="Ask the household admin to change your role." />
            <Input label="New password" type="password" placeholder="Leave blank to keep the current password" />
            <Input label="Confirm new password" type="password" placeholder="Type it again" />
            <Button color="primary" radius="full" className="self-start">Save</Button>
          </CardBody></Card>
        </Tab>
        <Tab key="home" title="Household">
          <Card shadow="md" radius="lg" className="max-w-2xl"><CardBody className="gap-4 p-5">
            <Input label="Household name" defaultValue="Sample Home" />
            <Select label="Currency" defaultSelectedKeys={["GBP"]}>
              {[["GBP", "GBP, British pound"], ["NGN", "NGN, Nigerian naira"], ["KES", "KES, Kenyan shilling"], ["USD", "USD, US dollar"]].map(([k, l]) => <SelectItem key={k}>{l}</SelectItem>)}
            </Select>
            <Input label="Rate: naira per pound" defaultValue="1900" description="Used to show T-Bill and fee amounts in pounds." />
            <Select label="Year starts in" defaultSelectedKeys={["jan"]}><SelectItem key="jan">January</SelectItem><SelectItem key="apr">April</SelectItem></Select>
            <Button color="primary" radius="full" className="self-start">Save</Button>
          </CardBody></Card>
        </Tab>
        <Tab key="people" title="People">
          <Card shadow="md" radius="lg" className="max-w-2xl"><CardBody className="gap-2 p-5">
            {PEOPLE.map(([n, role, color]) => (
              <div key={n} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-default-100">
                <Avatar name={n.slice(0, 2)} color={color} /><div className="flex-1"><p className="font-semibold">{n}</p><p className="text-sm text-default-500">{role}</p></div>
                <Button size="sm" variant="flat" radius="full">Manage</Button>
              </div>
            ))}
            <Button variant="flat" color="primary" radius="full" className="mt-2 self-start">Add a person</Button>
          </CardBody></Card>
        </Tab>
        <Tab key="backup" title="Backup">
          <Card shadow="md" radius="lg" className="max-w-2xl"><CardBody className="gap-4 p-5">
            <p className="text-sm text-default-500">Last backup today at 18:00 to the USB stick.</p>
            <ImportTemplate />
            <Switch defaultSelected>Back up every day</Switch>
            <Switch defaultSelected>Protect backups with a password</Switch>
            <div className="flex flex-wrap gap-2"><Button color="primary" radius="full">Back up now</Button><Button variant="flat" color="danger" radius="full">Restore from a backup</Button><Button variant="flat" radius="full">Export to Excel</Button></div>
          </CardBody></Card>
        </Tab>
        <Tab key="ai" title="Assistant">
          <Card shadow="md" radius="lg" className="max-w-2xl"><CardBody className="gap-4 p-5">
            <Switch isSelected={ai} onValueChange={setAi}>Use the assistant</Switch>
            <Select label="Provider" isDisabled={!ai} defaultSelectedKeys={["ollama"]}>
              {[["ollama", "Ollama (this computer)"], ["lmstudio", "LM Studio (this computer)"], ["openai", "OpenAI"], ["claude", "Claude"], ["gemini", "Google Gemini"]].map(([k, l]) => <SelectItem key={k}>{l}</SelectItem>)}
            </Select>
            <Input label="Web address" isDisabled={!ai} defaultValue="http://localhost:11434/v1" />
            <Input label="Key" type="password" isDisabled={!ai} placeholder="Not needed for models on this computer" />
            <p className="text-xs text-default-500">Online providers receive what you send them. Keys are never put in backups.</p>
          </CardBody></Card>
        </Tab>
      </Tabs>
    </>
  );
}
