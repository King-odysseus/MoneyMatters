import React from "react";
import { Button, Card, CardBody, Checkbox, Input, Link } from "@heroui/react";
import { Logo } from "./ui";

// Shared frame for the auth screens (sign in, sign up, forgot, reset, invite).
// They sit outside the app shell: no sidebar, no assistant, just a centred card
// with the brand above the title, the same wordmark the sidebar uses.
export function AuthShell({ title, sub, children, footer }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center gap-2 text-center">
          <Logo className="h-12 w-12" />
          <span className="text-xl font-bold">
            Money<span className="text-primary">Matters</span>
          </span>
        </div>
        <Card shadow="md" radius="lg">
          <CardBody className="gap-4 p-6">
            <div>
              <h1 className="text-xl font-semibold">{title}</h1>
              {sub && <p className="mt-1 text-sm text-default-500">{sub}</p>}
            </div>
            {children}
          </CardBody>
        </Card>
        {footer && (
          <p className="mt-4 text-center text-sm text-default-500">{footer}</p>
        )}
      </div>
    </div>
  );
}

// All five screens are sample data: the buttons do nothing and nothing is
// saved, which the mockup promises for every form on every screen.

export function SignIn() {
  return (
    <AuthShell
      title="Welcome back"
      sub="Sign in to your household."
      footer={<>New here? <Link href="#signup" color="primary">Create an account</Link></>}
    >
      <Input label="Email" type="email" placeholder="sam@example.com" />
      <Input label="Password" type="password" placeholder="Your password" />
      <div className="flex items-center justify-between gap-2">
        <Checkbox size="sm">Stay signed in</Checkbox>
        <Link href="#forgot" size="sm" color="primary">Forgot password?</Link>
      </div>
      <Button color="primary" radius="full" className="w-full">Sign in</Button>
    </AuthShell>
  );
}

export function SignUp() {
  return (
    <AuthShell
      title="Create an account"
      sub="Start a household, or join one with an invite later."
      footer={<>Already have an account? <Link href="#signin" color="primary">Sign in</Link></>}
    >
      <Input label="Your name" placeholder="Sam Ali" />
      <Input label="Email" type="email" placeholder="sam@example.com" />
      <Input label="Password" type="password" placeholder="At least 8 characters" />
      <Input label="Confirm password" type="password" placeholder="Type it again" />
      <Button color="primary" radius="full" className="w-full">Create account</Button>
    </AuthShell>
  );
}

export function ForgotPassword() {
  return (
    <AuthShell
      title="Forgot password"
      sub="Enter the email of your account and we will send a reset link."
      footer={<Link href="#signin" color="primary">Back to sign in</Link>}
    >
      <Input label="Email" type="email" placeholder="sam@example.com" />
      <Button color="primary" radius="full" className="w-full">Email me a reset link</Button>
      <p className="text-xs text-default-500">
        In the sample the link goes to the reset screen, so you can follow the whole flow.
      </p>
    </AuthShell>
  );
}

export function ResetPassword() {
  return (
    <AuthShell
      title="Reset password"
      sub="Choose a new password for your account."
      footer={<Link href="#signin" color="primary">Back to sign in</Link>}
    >
      <Input label="New password" type="password" placeholder="At least 8 characters" />
      <Input label="Confirm new password" type="password" placeholder="Type it again" />
      <Button color="primary" radius="full" className="w-full">Set new password</Button>
    </AuthShell>
  );
}

export function InviteAccept() {
  return (
    <AuthShell
      title="Join Sample Home"
      sub="Sam invited you to their household. Set up your login to join."
      footer={<>Do not recognise this? <Link href="#signin" color="primary">Sign in instead</Link></>}
    >
      <Input label="Your name" placeholder="Alex Ali" />
      <Input label="Email" type="email" placeholder="alex@example.com" description="The email the invite was sent to." />
      <Input label="Password" type="password" placeholder="At least 8 characters" />
      <Input label="Confirm password" type="password" placeholder="Type it again" />
      <Button color="primary" radius="full" className="w-full">Join the household</Button>
    </AuthShell>
  );
}