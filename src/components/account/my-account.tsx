"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Camera } from "lucide-react";
import { toast } from "sonner";

import { Field, FormAlert, PasswordInput, PasswordMeter } from "@/components/auth";
import { Panel } from "@/components/kit/panel";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { type AuthError, authRequest } from "@/lib/auth/client";
import { PASSWORD_MAX, PASSWORD_MIN } from "@/lib/auth/password";
import { shrinkImage } from "@/lib/upload-client";

export type ProfileData = {
  name: string;
  email: string;
  phone: string;
  photoAt: string | null;
  pendingEmail: string | null;
};

const fieldError = (failure: AuthError | null, field: string) =>
  failure?.field === field ? failure.message : undefined;

/** Name, phone and photo. */
export function ProfilePanel({ profile }: { profile: ProfileData }) {
  const router = useRouter();
  const [name, setName] = React.useState(profile.name);
  const [phone, setPhone] = React.useState(profile.phone);
  const [busy, setBusy] = React.useState(false);
  const [photoBusy, setPhotoBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const file = React.useRef<HTMLInputElement>(null);

  const upload = async (chosen: File) => {
    setFailure(null);
    setPhotoBusy(true);
    try {
      const body = new FormData();
      body.set("photo", await shrinkImage(chosen, 320));
      const response = await fetch("/api/account/photo", { method: "POST", body });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw { status: response.status, code: data?.error?.code ?? "unknown", message: data?.error?.message ?? "That photo couldn't be saved." };
      }
      toast.success("Photo saved.");
      router.refresh();
    } catch (error) {
      setFailure(error as AuthError);
    } finally {
      setPhotoBusy(false);
    }
  };

  return (
    <Panel label="Profile" title="Profile" description="How your team sees you in Fowlex.">
      <form
        noValidate
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setFailure(null);
          setBusy(true);
          try {
            await authRequest("/api/account", "PATCH", { name, phone });
            toast.success("Saved.");
            router.refresh();
          } catch (error) {
            setFailure(error as AuthError);
          } finally {
            setBusy(false);
          }
        }}
      >
        {failure && !failure.field && <FormAlert title={failure.message} />}
        <div className="flex items-center gap-4">
          {profile.photoAt ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={`/api/account/photo?v=${encodeURIComponent(profile.photoAt)}`}
              alt="Your photo"
              className="size-16 rounded-full object-cover ring-1 ring-line"
            />
          ) : (
            <Avatar name={profile.name} size={64} />
          )}
          <div className="flex flex-wrap gap-2">
            <input
              ref={file}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              aria-label="Choose a photo"
              onChange={(e) => {
                const chosen = e.target.files?.[0];
                e.target.value = "";
                if (chosen) void upload(chosen);
              }}
            />
            <Button type="button" size="sm" variant="secondary" loading={photoBusy} onClick={() => file.current?.click()}>
              <Camera className="size-4" aria-hidden />
              {profile.photoAt ? "Change photo" : "Add a photo"}
            </Button>
            {profile.photoAt && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={async () => {
                  await authRequest("/api/account/photo", "DELETE");
                  router.refresh();
                }}
              >
                Remove
              </Button>
            )}
          </div>
        </div>
        <Field id="account-name" label="Name" error={fieldError(failure, "name")}>
          {(a11y) => (
            <Input {...a11y} autoComplete="name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          )}
        </Field>
        <Field id="account-phone" label="Phone" error={fieldError(failure, "phone")}>
          {(a11y) => (
            <Input
              {...a11y}
              type="tel"
              autoComplete="tel"
              inputMode="tel"
              placeholder="0803 123 4567"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          )}
        </Field>
        <Button type="submit" loading={busy} disabled={!name.trim()}>
          Save
        </Button>
      </form>
    </Panel>
  );
}

/** The email they sign in with: moved only once the code sent to the new address is entered. */
export function EmailPanel({ profile }: { profile: ProfileData }) {
  const router = useRouter();
  const [changing, setChanging] = React.useState(false);
  const [email, setEmail] = React.useState("");
  const [sentTo, setSentTo] = React.useState<string | null>(profile.pendingEmail);
  const [code, setCode] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);

  const send = async (to: string) => {
    setFailure(null);
    setBusy(true);
    try {
      const result = await authRequest<{ sentTo: string }>("/api/account/email", "POST", { email: to });
      setSentTo(result.sentTo);
      setChanging(false);
    } catch (error) {
      setFailure(error as AuthError);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel
      label="Email"
      title="Email"
      description="You sign in with it, and Fowlex writes to it."
      actions={
        !changing &&
        !sentTo && (
          <Button size="sm" variant="secondary" onClick={() => setChanging(true)}>
            Change email
          </Button>
        )
      }
    >
      <p className="font-semibold text-fg">{profile.email}</p>
      {failure && !failure.field && <FormAlert title={failure.message} />}
      {changing && (
        <form
          noValidate
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void send(email);
          }}
        >
          <Field
            id="new-email"
            label="New email"
            hint="We'll send a code there. Nothing changes until you enter it."
            error={fieldError(failure, "email")}
          >
            {(a11y) => (
              <Input
                {...a11y}
                type="email"
                autoComplete="email"
                autoCapitalize="none"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            )}
          </Field>
          <div className="flex gap-2">
            <Button type="submit" loading={busy} disabled={!email.trim()}>
              Send a code
            </Button>
            <Button variant="ghost" onClick={() => setChanging(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {sentTo && (
        <form
          noValidate
          className="mt-4 space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setFailure(null);
            setBusy(true);
            try {
              await authRequest("/api/account/email/confirm", "POST", { code });
              toast.success(`You now sign in with ${sentTo}.`);
              setSentTo(null);
              setCode("");
              router.refresh();
            } catch (error) {
              setFailure(error as AuthError);
              setCode("");
            } finally {
              setBusy(false);
            }
          }}
        >
          <Field
            id="email-code"
            label={`Code sent to ${sentTo}`}
            hint="Check that inbox (and its spam). The code works for 30 minutes."
            error={fieldError(failure, "code")}
          >
            {(a11y) => (
              <Input
                {...a11y}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="123456"
                className="num tracking-[0.3em]"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, "").slice(0, 7))}
              />
            )}
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={busy} disabled={!code.trim()}>
              Change my email
            </Button>
            <Button variant="ghost" onClick={() => void send(sentTo)}>
              Send a new code
            </Button>
          </div>
        </form>
      )}
    </Panel>
  );
}

/** Changing the password: the current one first, sign-up's rules and meter; other devices signed out. */
export function PasswordPanel({ avoid }: { avoid: string[] }) {
  const [current, setCurrent] = React.useState("");
  const [next, setNext] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  return (
    <Panel
      label="Password"
      title="Password"
      description="Changing it signs you out on every other device, and we email you to say so."
    >
      <form
        noValidate
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setFailure(null);
          setBusy(true);
          try {
            await authRequest("/api/account/password", "POST", { current, next });
            setCurrent("");
            setNext("");
            toast.success("Password changed. You're signed out everywhere else.");
          } catch (error) {
            setFailure(error as AuthError);
          } finally {
            setBusy(false);
          }
        }}
      >
        {failure && !failure.field && <FormAlert title={failure.message} />}
        <Field id="current-password" label="Current password" error={fieldError(failure, "current")}>
          {(a11y) => (
            <PasswordInput
              {...a11y}
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
            />
          )}
        </Field>
        <Field id="new-password" label="New password" error={fieldError(failure, "next")}>
          {(a11y) => (
            <PasswordInput
              {...a11y}
              autoComplete="new-password"
              maxLength={PASSWORD_MAX}
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
          )}
        </Field>
        <PasswordMeter value={next} avoid={avoid} />
        <Button type="submit" loading={busy} disabled={!current || next.length < PASSWORD_MIN}>
          Change password
        </Button>
      </form>
    </Panel>
  );
}
