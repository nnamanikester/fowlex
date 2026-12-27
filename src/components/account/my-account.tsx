"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Camera, KeyRound, Mail } from "lucide-react";
import { toast } from "sonner";

import {
  AnswerRow,
  Answers,
  FlowBar,
  FlowSheet,
  nextAction,
  Question,
  QuestionSheet,
  TextStep,
  useFlow,
} from "@/components/flow";
import { Field, FormAlert, PasswordInput, PasswordMeter } from "@/components/auth";
import { Panel } from "@/components/kit/panel";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { type AuthError, authRequest } from "@/lib/auth/client";
import { PASSWORD_MAX, PASSWORD_MIN } from "@/lib/auth/password";
import { shrinkImage } from "@/lib/upload-client";
import { useAction } from "@/lib/use-action";
import { WHY } from "@/lib/offline/online-only";
import { NeedsSignal } from "@/components/offline/needs-signal";
import { changeOrKeep, savedWords } from "@/lib/offline/change";
import { refreshWhenOnline } from "@/lib/offline/outbox";

export type ProfileData = {
  name: string;
  email: string;
  phone: string;
  photoAt: string | null;
  pendingEmail: string | null;
};

/*
 * The account panels (docs/flows.md, "Settings and account"): each answer a tap to change, one
 * question at a time. The rules don't change: the email moves only with the code sent to the new
 * address, and the password only with the current one (account routes refuse support visits).
 */

/** Name, phone and photo: the photo a tap to choose, the name and phone a question each. */
export function ProfilePanel({ profile }: { profile: ProfileData }) {
  const router = useRouter();
  const [asking, setAsking] = React.useState<"name" | "phone" | null>(null);
  const [value, setValue] = React.useState("");
  const [photoBusy, setPhotoBusy] = React.useState(false);
  const [photoFailure, setPhotoFailure] = React.useState<AuthError | null>(null);
  const file = React.useRef<HTMLInputElement>(null);
  const action = useAction();

  const ask = (field: "name" | "phone") => {
    action.clear();
    setValue(shown[field]);
    setAsking(field);
  };
  // A name or phone changed with no signal: kept on the phone, and shown here meanwhile.
  const [kept, setKept] = React.useState<{ name?: string; phone?: string }>({});
  const shown = { name: kept.name ?? profile.name, phone: kept.phone ?? profile.phone };
  const save = () => {
    if (asking === "name" && !value.trim()) return;
    const change = { ...shown, [asking!]: value };
    void action.run(() => changeOrKeep("/api/account", change, { label: "Your name and phone", farm: null }), {
      success: (sent) => savedWords(sent),
      onSuccess: (sent) => {
        if (sent.queued) setKept(change);
        setAsking(null);
        refreshWhenOnline(router);
      },
    });
  };

  const upload = async (chosen: File) => {
    setPhotoFailure(null);
    setPhotoBusy(true);
    try {
      const body = new FormData();
      body.set("photo", await shrinkImage(chosen, 320));
      const response = await fetch("/api/account/photo", { method: "POST", body });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw {
          status: response.status,
          code: data?.error?.code ?? "unknown",
          message: data?.error?.message ?? "That photo couldn't be saved.",
        };
      }
      toast.success("Photo saved.");
      router.refresh();
    } catch (error) {
      setPhotoFailure(error as AuthError);
    } finally {
      setPhotoBusy(false);
    }
  };

  return (
    <Panel label="Profile" title="Profile" description="How your team sees you in Fowlex.">
      <div className="space-y-4">
        {photoFailure && <FormAlert title={photoFailure.message} />}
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
            <NeedsSignal reason="Your photo goes up as it is.">
              {(noSignal) => (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  changes={false}
                  loading={photoBusy}
                  disabled={noSignal}
                  onClick={() => file.current?.click()}
                >
                  <Camera className="size-4" aria-hidden />
                  {profile.photoAt ? "Change photo" : "Add a photo"}
                </Button>
              )}
            </NeedsSignal>
            {profile.photoAt && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                changes={false}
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
        <Answers>
          <AnswerRow label="Name" value={shown.name} onChange={() => ask("name")} />
          <AnswerRow label="Phone" value={shown.phone} onChange={() => ask("phone")} />
        </Answers>
      </div>

      {asking && (
        <QuestionSheet
          title={asking === "name" ? "Change your name" : "Change your phone"}
          question={asking === "name" ? "What's your name?" : "What's your phone number?"}
          hint={
            asking === "name" ? "As your team knows you." : "So your team can call you. Leave it empty to take it off."
          }
          onClose={() => setAsking(null)}
          busy={action.busy}
          problem={action.failure?.message}
          save={{ label: "Save", onClick: save, loading: action.busy }}
        >
          {asking === "name" ? (
            <TextStep
              id="account-name"
              label="Name"
              autoComplete="name"
              maxLength={80}
              value={value}
              onChange={(v) => {
                action.clear();
                setValue(v);
              }}
              onDone={save}
            />
          ) : (
            <TextStep
              id="account-phone"
              label="Phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="0803 123 4567"
              value={value}
              onChange={(v) => {
                action.clear();
                setValue(v);
              }}
              onDone={save}
              invalid={action.failure?.field === "phone"}
            />
          )}
        </QuestionSheet>
      )}
    </Panel>
  );
}

const digits = (value: string) => value.replace(/[^\d ]/g, "").slice(0, 7);

/**
 * The email they sign in with: a new address, then the code sent there. Nothing moves until the
 * code is entered; a code already on its way picks up there.
 */
export function EmailPanel({ profile }: { profile: ProfileData }) {
  const [open, setOpen] = React.useState<"email" | "code" | null>(null);
  const [sentTo, setSentTo] = React.useState<string | null>(profile.pendingEmail);
  return (
    <Panel label="Email" title="Email" description="You sign in with it, and Fowlex writes to it.">
      <div className="space-y-3">
        <Answers>
          <AnswerRow label="Email" value={profile.email} onChange={() => setOpen("email")} />
        </Answers>
        {sentTo && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-brand-subtle px-4 py-3">
            <p className="flex items-center gap-2 text-sm text-brand-fg">
              <Mail className="size-4 shrink-0" aria-hidden />A code is waiting at {sentTo}.
            </p>
            <Button size="sm" changes={false} onClick={() => setOpen("code")}>
              Enter the code
            </Button>
          </div>
        )}
      </div>
      {open && (
        <EmailFlow
          first={open}
          sentTo={sentTo}
          onSent={setSentTo}
          onClose={() => setOpen(null)}
          onChanged={() => {
            setSentTo(null);
            setOpen(null);
          }}
        />
      )}
    </Panel>
  );
}

function EmailFlow({
  first,
  sentTo,
  onSent,
  onClose,
  onChanged,
}: {
  first: "email" | "code";
  sentTo: string | null;
  onSent: (to: string) => void;
  onClose: () => void;
  onChanged: () => void;
}) {
  const router = useRouter();
  const order = ["email", "code"] as const;
  const flow = useFlow(order, first);
  const [email, setEmail] = React.useState("");
  const [code, setCode] = React.useState("");
  const action = useAction();

  const send = (to: string) =>
    void action.run(() => authRequest<{ sentTo: string }>("/api/account/email", "POST", { email: to }), {
      onSuccess: (result) => {
        onSent(result.sentTo);
        flow.go("code");
      },
    });
  const confirm = () =>
    void action
      .run(() => authRequest("/api/account/email/confirm", "POST", { code }), {
        success: `You now sign in with ${sentTo}.`,
        onSuccess: () => {
          router.refresh();
          onChanged();
        },
      })
      .then(() => setCode(""));

  return (
    <FlowSheet
      title="Change your email"
      onClose={() => !action.busy && onClose()}
      index={flow.index}
      count={order.length}
      step={flow.at}
      order={order}
      bar={
        <FlowBar
          onBack={flow.back}
          busy={action.busy}
          problem={action.failure?.message}
          primary={
            flow.at === "email"
              ? {
                  label: "Send a code",
                  onClick: () => email.trim() && send(email.trim()),
                  loading: action.busy,
                  needsSignal: WHY.identity,
                }
              : {
                  label: "Change my email",
                  onClick: () => code.trim() && confirm(),
                  loading: action.busy,
                  needsSignal: WHY.identity,
                }
          }
        />
      }
    >
      {flow.at === "email" && (
        <Question title="Your new email?" hint="We'll send a code there. Nothing changes until you enter it.">
          <TextStep
            id="new-email"
            label="New email"
            type="email"
            inputMode="email"
            autoComplete="email"
            value={email}
            onChange={(v) => {
              action.clear();
              setEmail(v);
            }}
            onDone={() => email.trim() && send(email.trim())}
            invalid={action.failure?.field === "email"}
          />
        </Question>
      )}
      {flow.at === "code" && (
        <Question
          title={`The code sent to ${sentTo}?`}
          hint="Check that inbox (and its spam). The code works for 30 minutes."
        >
          <div className="space-y-4">
            <Field id="email-code" label="The code">
              {(a11y) => (
                <Input
                  {...a11y}
                  autoFocus
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="123456"
                  aria-invalid={action.failure?.field === "code" || undefined}
                  className="num h-16 text-3xl tracking-[0.3em] sm:text-3xl"
                  value={code}
                  onChange={(e) => {
                    action.clear();
                    setCode(digits(e.target.value));
                  }}
                />
              )}
            </Field>
            {sentTo && (
              <Button variant="ghost" changes={false} disabled={action.busy} onClick={() => send(sentTo)}>
                Send a new code
              </Button>
            )}
          </div>
        </Question>
      )}
    </FlowSheet>
  );
}

/** Changing the password: the current one first, then the new one with sign-up's rules and meter. */
export function PasswordPanel({ avoid }: { avoid: string[] }) {
  const [open, setOpen] = React.useState(false);
  return (
    <Panel
      label="Password"
      title="Password"
      description="Changing it signs you out on every other device, and we email you to say so."
    >
      <NeedsSignal reason="It proves who you are, so it happens with a signal.">
        {(noSignal) => (
          <Button variant="secondary" changes={false} disabled={noSignal} onClick={() => setOpen(true)}>
            <KeyRound className="size-4" aria-hidden /> Change your password
          </Button>
        )}
      </NeedsSignal>
      {open && <PasswordFlow avoid={avoid} onClose={() => setOpen(false)} />}
    </Panel>
  );
}

function PasswordFlow({ avoid, onClose }: { avoid: string[]; onClose: () => void }) {
  const order = ["current", "next"] as const;
  const flow = useFlow(order);
  const [current, setCurrent] = React.useState("");
  const [next, setNext] = React.useState("");
  const [tried, setTried] = React.useState(false);
  const action = useAction();
  const blocker =
    flow.at === "current"
      ? current
        ? undefined
        : "Type your current password."
      : next.length < PASSWORD_MIN
        ? `Use at least ${PASSWORD_MIN} characters.`
        : undefined;

  const go = () => {
    setTried(true);
    if (blocker) return;
    setTried(false);
    if (flow.at === "current") return flow.go("next");
    void action.run(
      () =>
        authRequest("/api/account/password", "POST", { current, next }).catch((e) => {
          // A wrong current password is said on its own question.
          if ((e as AuthError).field === "current") flow.go("current");
          throw e;
        }),
      { success: "Password changed. You're signed out everywhere else.", onSuccess: onClose },
    );
  };

  return (
    <FlowSheet
      title="Change your password"
      onClose={() => !action.busy && onClose()}
      index={flow.index}
      count={order.length}
      step={flow.at}
      order={order}
      bar={
        <FlowBar
          onBack={flow.back}
          busy={action.busy}
          problem={action.failure?.message ?? (tried ? blocker : undefined)}
          primary={
            flow.at === "current"
              ? nextAction(go)
              : {
                  label: "Change password",
                  onClick: go,
                  loading: action.busy,
                  icon: <KeyRound />,
                  needsSignal: WHY.identity,
                }
          }
        />
      }
    >
      {flow.at === "current" && (
        <Question title="Your current password?" hint="So we know it's you.">
          <Field id="current-password" label="Current password">
            {(a11y) => (
              <PasswordInput
                {...a11y}
                autoFocus
                autoComplete="current-password"
                value={current}
                onChange={(e) => {
                  action.clear();
                  setCurrent(e.target.value);
                }}
                onKeyDown={(e) => e.key === "Enter" && go()}
              />
            )}
          </Field>
        </Question>
      )}
      {flow.at === "next" && (
        <Question
          title="Your new password?"
          hint={`At least ${PASSWORD_MIN} characters. A few words together are easy to remember.`}
        >
          <div className="space-y-3">
            <Field id="new-password" label="New password">
              {(a11y) => (
                <PasswordInput
                  {...a11y}
                  autoFocus
                  autoComplete="new-password"
                  maxLength={PASSWORD_MAX}
                  value={next}
                  onChange={(e) => {
                    action.clear();
                    setNext(e.target.value);
                  }}
                />
              )}
            </Field>
            <PasswordMeter value={next} avoid={avoid} />
          </div>
        </Question>
      )}
    </FlowSheet>
  );
}
