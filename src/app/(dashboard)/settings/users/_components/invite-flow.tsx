"use client";

import * as React from "react";
import { Send } from "lucide-react";

import {
  ChoiceStep,
  ConfirmSentence,
  FlowBar,
  FlowSheet,
  nextAction,
  type Option,
  Question,
  QuestionSheet,
  TextStep,
  useFlow,
} from "@/components/flow";
import { HelpLink } from "@/components/help/help-link";
import { Choice } from "@/components/simple-flow";
import { apiRequest, asProblem } from "@/lib/auth/client";
import type { FarmAccess, FarmOption } from "@/lib/farms/view";
import { isEmail, TEAM_CHOICES, type TeamChoice } from "@/lib/onboarding/rules";
import { useAction } from "@/lib/use-action";
import { WHY } from "@/lib/offline/online-only";

export const EVERY_FARM: FarmAccess = { allFarms: true, farmIds: [] };

/** Ready to send: every farm, or at least one farm ticked. */
export const chosenFarms = (access: FarmAccess) => access.allFarms || access.farmIds.length > 0;

const ROLE_OPTIONS: Option<TeamChoice>[] = TEAM_CHOICES.map((c) => ({
  value: c.role,
  title: c.title,
  detail: c.detail,
}));
/** What they'll do, in the sentence: "Invite kemi@… to sell for you". */
const ROLE_WORDS: Record<TeamChoice, string> = {
  staff: "as a farm hand",
  manager: "as a manager",
  sales: "to sell for you",
  finance: "to keep the accounts",
  owner: "as a partner, an owner like you",
};

/** "on every farm", "on North site and South site". */
export function farmsWords(access: FarmAccess, farms: FarmOption[]) {
  if (access.allFarms) return "on every farm";
  const names = farms.filter((f) => access.farmIds.includes(f.id)).map((f) => f.name);
  return `on ${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]}`;
}

/**
 * Which farms someone works on, with the same role on each: every farm (and any added later), or
 * only the ones ticked. Only asked when the business has more than one farm.
 */
export function FarmsAnswer({
  farms,
  value,
  onChange,
}: {
  farms: FarmOption[];
  value: FarmAccess;
  onChange: (access: FarmAccess) => void;
}) {
  const tick = (id: string) => {
    const ids = value.farmIds.includes(id) ? value.farmIds.filter((f) => f !== id) : [...value.farmIds, id];
    onChange({ allFarms: false, farmIds: farms.filter((f) => ids.includes(f.id)).map((f) => f.id) });
  };
  return (
    <div className="space-y-4">
      <ChoiceStep
        options={[
          { value: "all", title: "Every farm", detail: "And any farm added later" },
          { value: "some", title: "Only some farms", detail: "Tick the ones they work on" },
        ]}
        value={value.allFarms ? "all" : "some"}
        usual="all"
        onChoose={(v) => onChange(v === "all" ? EVERY_FARM : { allFarms: false, farmIds: value.farmIds })}
      />
      {!value.allFarms && (
        <div role="group" aria-label="The farms they work on" className="grid gap-2">
          {farms.map((f) => (
            <Choice
              key={f.id}
              mark="check"
              label={f.name}
              selected={value.farmIds.includes(f.id)}
              onSelect={() => tick(f.id)}
              title={f.name}
              detail={f.state || undefined}
            />
          ))}
        </div>
      )}
    </div>
  );
}

type Step = "email" | "role" | "farms" | "confirm";

/**
 * Inviting someone (docs/flows.md, "Settings and account"): their email, what they do (in plain
 * words: farm hand, manager, sales, accounts, partner; usually what most of the team does), the
 * farms (only with more than one), then the sentence and Send. The invite is the same as setup's.
 */
export function InviteFlow({
  farms,
  usualRole,
  onClose,
  onSent,
}: {
  farms: FarmOption[];
  /** What most of the team does: a new person usually does it too. */
  usualRole: TeamChoice;
  onClose: () => void;
  onSent: (email: string) => void;
}) {
  const order: readonly Step[] =
    farms.length > 1 ? ["email", "role", "farms", "confirm"] : ["email", "role", "confirm"];
  const flow = useFlow(order);
  const [email, setEmail] = React.useState("");
  const [role, setRole] = React.useState<TeamChoice | null>(null);
  const [access, setAccess] = React.useState<FarmAccess>(EVERY_FARM);
  const [tried, setTried] = React.useState(false);
  const action = useAction();
  const address = email.trim();

  const blocker =
    flow.at === "email"
      ? !address
        ? "Type their email."
        : !isEmail(address)
          ? "That email doesn't look right. Check it and try again."
          : undefined
      : flow.at === "farms" && !chosenFarms(access)
        ? "Tick at least one farm."
        : undefined;
  const next = () => {
    setTried(true);
    if (blocker) return;
    setTried(false);
    flow.next();
  };
  const send = () =>
    void action.run(
      () =>
        apiRequest("/api/users/invites", "POST", {
          email: address,
          role,
          ...(farms.length > 1 ? access : EVERY_FARM),
        }).catch((e) => {
          // The server's word on the email (on the team already) is said on its own question.
          if (asProblem(e).field === "email") flow.go("email");
          throw e;
        }),
      {
        onSuccess: () => onSent(address),
      },
    );

  const problem = action.failure?.message ?? (tried ? blocker : undefined);
  return (
    <FlowSheet
      title="Invite someone"
      help={<HelpLink screen="sheet:invite" />}
      onClose={() => !action.busy && onClose()}
      index={flow.index}
      count={order.length}
      step={flow.at}
      order={order}
      bar={
        <FlowBar
          onBack={flow.back}
          busy={action.busy}
          problem={problem}
          primary={
            flow.at === "confirm"
              ? {
                  label: "Send the invite",
                  onClick: send,
                  loading: action.busy,
                  icon: <Send />,
                  needsSignal: WHY.reach,
                }
              : flow.at === "role"
                ? null
                : nextAction(next)
          }
        />
      }
    >
      {flow.at === "email" && (
        <Question
          title="What's their email?"
          hint="We email them a link to join. Someone new sets a name and password; someone already on Fowlex uses theirs."
        >
          <TextStep
            id="invite-email"
            label="Their email"
            type="email"
            inputMode="email"
            autoComplete="off"
            placeholder="musa@example.com"
            value={email}
            onChange={(e) => {
              action.clear();
              setEmail(e);
            }}
            onDone={next}
            invalid={tried && !!blocker}
          />
        </Question>
      )}
      {flow.at === "role" && (
        <Question title="What do they do?" hint="They see only what their work needs. You can change it later.">
          <ChoiceStep
            options={ROLE_OPTIONS}
            value={role}
            usual={usualRole}
            onChoose={(r) => {
              action.clear();
              setRole(r);
              flow.next();
            }}
          />
        </Question>
      )}
      {flow.at === "farms" && (
        <Question title="Which farms do they work on?" hint="They do the same work on each.">
          <FarmsAnswer farms={farms} value={access} onChange={setAccess} />
        </Question>
      )}
      {flow.at === "confirm" && role && (
        <Question title="Send the invite?">
          <ConfirmSentence>
            Invite {address} {ROLE_WORDS[role]}
            {farms.length > 1 ? `, ${farmsWords(access, farms)}` : ""}. The link in their email works once, for seven
            days.
          </ConfirmSentence>
        </Question>
      )}
    </FlowSheet>
  );
}

/** Which farms someone already on the team works on: one question, then Save. */
export function FarmsCard({
  name,
  farms,
  initial,
  onClose,
  onSave,
}: {
  name: string;
  farms: FarmOption[];
  initial: FarmAccess;
  onClose: () => void;
  onSave: (access: FarmAccess) => Promise<unknown>;
}) {
  const [access, setAccess] = React.useState(initial);
  const [tried, setTried] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const save = async () => {
    setTried(true);
    if (!chosenFarms(access)) return;
    setBusy(true);
    try {
      await onSave(access);
    } finally {
      setBusy(false);
    }
  };
  return (
    <QuestionSheet
      title={`Change ${name}'s farms`}
      question={`Which farms does ${name} work on?`}
      hint="They do the same work on each."
      onClose={onClose}
      busy={busy}
      problem={tried && !chosenFarms(access) ? "Tick at least one farm." : undefined}
      save={{ label: "Save", onClick: () => void save(), loading: busy }}
    >
      <FarmsAnswer farms={farms} value={access} onChange={setAccess} />
    </QuestionSheet>
  );
}
