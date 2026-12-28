"use client";

import * as React from "react";
import { CircleCheck, Egg, Trash2 } from "lucide-react";

import {
  ChoiceStep,
  ConfirmSentence,
  CountStep,
  FlowBar,
  FlowSheet,
  nextAction,
  Question,
  useFlow,
} from "@/components/flow";
import { HelpLink } from "@/components/help/help-link";
import { savedOnPhone } from "@/lib/flows/words";
import { sendOrKeep, useRequestId } from "@/lib/offline/outbox";
import { type ClearsTo, fertility } from "@/lib/hatchery/rules";
import type { SettingView } from "@/lib/hatchery/settings";
import { useAction } from "@/lib/use-action";

const n = (x: number) => x.toLocaleString("en-NG");
const eggs = (x: number) => `${n(x)} egg${x === 1 ? "" : "s"}`;

/**
 * The first candling (day 7 to 10), one question a screen (docs/flows.md): how many clear eggs,
 * how many early dead, what happens to the clears (asked only when there are some), then one
 * sentence with how fertile they were. Clear eggs are good to eat: sold, they go back to the stock.
 */
export function CandleFlow({
  setting,
  today,
  onClose,
  onDone,
}: {
  setting: SettingView;
  today: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [clear, setClear] = React.useState(setting.candling?.clear ?? 0);
  const [earlyDead, setEarlyDead] = React.useState(setting.candling?.earlyDead ?? 0);
  const [clearsTo, setClearsTo] = React.useState<ClearsTo | null>(setting.candling?.clearsTo ?? null);
  const action = useAction();
  const [requestId] = useRequestId();
  type Step = "clear" | "dead" | "clears" | "confirm";
  const order: Step[] = ["clear", "dead", ...(clear > 0 ? (["clears"] as const) : []), "confirm"];
  const flow = useFlow(order);
  const go = (step: Step) => {
    action.clear();
    flow.go(step);
  };
  const after = (step: Step) => order[order.indexOf(step) + 1];
  const left = setting.eggs - clear - earlyDead;
  const rate = fertility(setting.eggs, clear);
  const problem =
    flow.at === "dead" && left < 0 ? `That's more than the ${eggs(setting.eggs)} set.` : action.failure?.message;

  const save = () =>
    void action.run(
      () =>
        sendOrKeep<SettingView>(
          `/api/hatchery/settings/${setting.id}/candling`,
          {
            on: setting.candling?.on ?? today,
            clear,
            earlyDead,
            clearsTo: clearsTo ?? "sold",
            version: setting.version,
          },
          { requestId, label: `${setting.number} candled` },
        ),
      {
        onSuccess: (sent) =>
          onDone(
            sent.queued
              ? savedOnPhone(`${setting.number} candled`)
              : `${sent.result.number} candled: ${sent.result.fertility}% fertile, ${n(sent.result.eggsIn)} eggs still in.`,
          ),
      },
    );

  const sentence =
    `${setting.number}: ${n(clear)} clear and ${n(earlyDead)} early dead of ${eggs(setting.eggs)}` +
    `${rate === null ? "" : `, ${rate}% fertile`}. ${eggs(Math.max(0, left))} stay in.` +
    (clear > 0
      ? clearsTo === "discarded"
        ? " The clear eggs are thrown away."
        : " The clear eggs go back to the stock to sell."
      : "");

  return (
    <FlowSheet
      title={`Candle ${setting.number}`}
      help={<HelpLink screen="sheet:candle" />}
      onClose={() => !action.busy && onClose()}
      index={flow.index}
      count={order.length}
      step={flow.at}
      order={order}
      bar={
        <FlowBar
          onBack={flow.back && (() => go(order[flow.index - 1]))}
          busy={action.busy}
          problem={problem}
          primary={
            flow.at === "confirm"
              ? { label: "Save candling", onClick: save, loading: action.busy, icon: <CircleCheck /> }
              : flow.at === "clears"
                ? null
                : nextAction(() => !(flow.at === "dead" && left < 0) && go(after(flow.at)))
          }
        />
      }
    >
      {flow.at === "clear" && (
        <Question title="How many clear eggs?" hint="Infertile: the light shows straight through.">
          <CountStep id="clear" label="Clear eggs" unit="egg" value={clear} onChange={setClear} max={setting.eggs} />
        </Question>
      )}
      {flow.at === "dead" && (
        <Question title="How many early dead?" hint="A blood ring, or no growth.">
          <CountStep
            id="earlyDead"
            label="Early dead"
            unit="egg"
            value={earlyDead}
            onChange={setEarlyDead}
            max={setting.eggs}
          />
        </Question>
      )}
      {flow.at === "clears" && (
        <Question title="What happens to the clear eggs?" hint="They're good to eat.">
          <ChoiceStep<ClearsTo>
            value={clearsTo}
            usual="sold"
            options={[
              { value: "sold", title: "Back to the stock to sell", icon: <Egg aria-hidden /> },
              { value: "discarded", title: "Thrown away", icon: <Trash2 aria-hidden /> },
            ]}
            onChoose={(to) => {
              setClearsTo(to);
              go("confirm");
            }}
          />
        </Question>
      )}
      {flow.at === "confirm" && (
        <Question title="Is this right?">
          <ConfirmSentence>{sentence}</ConfirmSentence>
        </Question>
      )}
    </FlowSheet>
  );
}

/**
 * The move to the hatcher on day 18, one question a screen: the late dead taken out, where they
 * hatch (asked only when there's a hatcher to move to), and one sentence.
 */
export function MoveFlow({
  setting,
  hatchers,
  today,
  onClose,
  onDone,
}: {
  setting: SettingView;
  hatchers: { id: string; name: string }[];
  today: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const others = hatchers.filter((h) => h.id !== setting.incubatorId);
  const [lateDead, setLateDead] = React.useState(setting.transfer?.lateDead ?? 0);
  const [hatcherId, setHatcherId] = React.useState(
    setting.transfer ? (setting.transfer.hatcherId ?? "") : (others[0]?.id ?? ""),
  );
  const action = useAction();
  const [requestId] = useRequestId();
  type Step = "dead" | "into" | "confirm";
  const order: Step[] = ["dead", ...(others.length ? (["into"] as const) : []), "confirm"];
  const flow = useFlow(order);
  const go = (step: Step) => {
    action.clear();
    flow.go(step);
  };
  const still = setting.eggs - (setting.candling ? setting.candling.clear + setting.candling.earlyDead : 0);
  const into = others.find((h) => h.id === hatcherId)?.name;
  const tooMany = lateDead > still;

  const save = () =>
    void action.run(
      () =>
        sendOrKeep<SettingView>(
          `/api/hatchery/settings/${setting.id}/transfer`,
          { on: setting.transfer?.on ?? today, lateDead, hatcherId: hatcherId || null, version: setting.version },
          { requestId, label: `${setting.number} moved to hatch` },
        ),
      {
        onSuccess: (sent) =>
          onDone(
            sent.queued
              ? savedOnPhone(`${setting.number} moved to hatch`)
              : `${sent.result.number}: ${n(sent.result.eggsIn)} eggs ${sent.result.transfer?.hatcherName ? `in ${sent.result.transfer.hatcherName}` : "left to hatch"}.`,
          ),
      },
    );

  const sentence =
    `${setting.number}: ${n(lateDead)} late dead taken out, ${eggs(Math.max(0, still - lateDead))} ` +
    (into ? `move to ${into} to hatch.` : `stay in ${setting.incubatorName} to hatch.`);

  return (
    <FlowSheet
      title={`Move ${setting.number} to hatch`}
      help={<HelpLink screen="sheet:move-eggs" />}
      onClose={() => !action.busy && onClose()}
      index={flow.index}
      count={order.length}
      step={flow.at}
      order={order}
      bar={
        <FlowBar
          onBack={flow.back && (() => go(order[flow.index - 1]))}
          busy={action.busy}
          problem={flow.at === "dead" && tooMany ? `Only ${eggs(still)} are still in.` : action.failure?.message}
          primary={
            flow.at === "confirm"
              ? { label: "Save the move", onClick: save, loading: action.busy, icon: <CircleCheck /> }
              : flow.at === "dead"
                ? nextAction(() => !tooMany && go(order[1]))
                : null
          }
        />
      }
    >
      {flow.at === "dead" && (
        <Question
          title="How many late dead?"
          hint={`Day ${setting.day}: the last three days, without turning. ${eggs(still)} are still in.`}
        >
          <CountStep id="lateDead" label="Late dead" unit="egg" value={lateDead} onChange={setLateDead} max={still} />
        </Question>
      )}
      {flow.at === "into" && (
        <Question title="Where do they hatch?">
          <ChoiceStep
            value={hatcherId}
            options={[
              ...others.map((h) => ({ value: h.id, title: h.name, detail: "Move them to this hatcher" })),
              { value: "", title: `Stay in ${setting.incubatorName}` },
            ]}
            onChoose={(id) => {
              setHatcherId(id);
              go("confirm");
            }}
          />
        </Question>
      )}
      {flow.at === "confirm" && (
        <Question title="Is this right?">
          <ConfirmSentence>{sentence}</ConfirmSentence>
        </Question>
      )}
    </FlowSheet>
  );
}
