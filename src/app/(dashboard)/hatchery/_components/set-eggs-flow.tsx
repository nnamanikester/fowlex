"use client";

import * as React from "react";
import Link from "next/link";
import { CircleCheck, Egg } from "lucide-react";

import {
  ChoiceStep,
  ConfirmSentence,
  CountStep,
  FlowBar,
  FlowSheet,
  nextAction,
  PickStep,
  Question,
  useFlow,
} from "@/components/flow";
import { HelpLink } from "@/components/help/help-link";
import { EmptyState } from "@/components/kit";
import { sendOrKeep, useRequestId } from "@/lib/offline/outbox";
import { dayWords, savedOnPhone } from "@/lib/flows/words";
import { hatchDayOf } from "@/lib/hatchery/rules";
import type { SetChoices, SettingView } from "@/lib/hatchery/settings";
import { trays } from "@/lib/logs/rules";
import { useAction } from "@/lib/use-action";

type Step = "flock" | "day" | "eggs" | "incubator" | "confirm";
const n = (x: number) => x.toLocaleString("en-NG");

/**
 * Set eggs, one question a screen (docs/flows.md): the breeder flock and the incubator are asked
 * only when there's more than one, the day they were collected only when more than one day has
 * eggs left, then how many (all that's left of that day, to start with), and one sentence saying
 * when they hatch.
 */

export function SetEggsFlow({
  choices,
  today,
  start,
  onClose,
  onDone,
}: {
  choices: SetChoices;
  today: string;
  /** A flock and day already chosen (a link from its daily log). */
  start: { flockId?: string; collectedOn?: string };
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { flocks, incubators } = choices;
  const [flockId, setFlockId] = React.useState(
    flocks.some((f) => f.id === start.flockId) ? start.flockId! : (flocks[0]?.id ?? ""),
  );
  const flock = flocks.find((f) => f.id === flockId);
  const daysLeft = (f = flock) => f?.days.filter((d) => d.left > 0) ?? [];
  const firstDay = (f = flock) => daysLeft(f).find((d) => d.date === start.collectedOn) ?? daysLeft(f)[0];
  const [collectedOn, setCollectedOn] = React.useState(firstDay()?.date ?? "");
  const chosenDay = flock?.days.find((d) => d.date === collectedOn);
  const [eggs, setEggs] = React.useState(chosenDay?.left ?? 0);
  const roomy = (count: number) => incubators.find((i) => i.room >= count)?.id ?? incubators[0]?.id ?? "";
  const [incubatorId, setIncubatorId] = React.useState(roomy(chosenDay?.left ?? 1));
  const incubator = incubators.find((i) => i.id === incubatorId);
  const [tried, setTried] = React.useState(false);
  const action = useAction();
  const [requestId] = useRequestId();

  const pickFlock = (id: string) => {
    setFlockId(id);
    const d = firstDay(flocks.find((f) => f.id === id));
    setCollectedOn(d?.date ?? "");
    setEggs(d?.left ?? 0);
    setIncubatorId(roomy(d?.left ?? 1));
  };
  const pickDay = (date: string) => {
    setCollectedOn(date);
    const left = flock?.days.find((x) => x.date === date)?.left ?? 0;
    setEggs(left);
    setIncubatorId(roomy(left));
  };

  const order: Step[] = [
    ...(flocks.length > 1 ? (["flock"] as const) : []),
    ...(daysLeft().length > 1 ? (["day"] as const) : []),
    "eggs",
    ...(incubators.length > 1 ? (["incubator"] as const) : []),
    "confirm",
  ];
  // Opened from a flock's daily log: its flock is chosen already.
  const flow = useFlow(
    order,
    start.flockId && order[0] === "flock" && flocks.some((f) => f.id === start.flockId) ? order[1] : order[0],
  );
  const go = (step: Step) => {
    setTried(false);
    action.clear();
    flow.go(step);
  };
  const after = (step: Step) => order[order.indexOf(step) + 1];

  const blocker =
    flow.at === "eggs" && eggs < 1
      ? "Say how many eggs."
      : flow.at === "eggs" && chosenDay && eggs > chosenDay.left
        ? `Only ${n(chosenDay.left)} eggs from that day are left to set.`
        : undefined;

  const set = () =>
    void action.run(
      () =>
        sendOrKeep<SettingView>(
          "/api/hatchery/settings",
          { flockId, incubatorId, collectedOn, setOn: today, eggs },
          { requestId, label: `${n(eggs)} eggs set` },
        ),
      {
        onSuccess: (sent) =>
          onDone(
            sent.queued
              ? savedOnPhone(`${n(eggs)} eggs set`)
              : `${sent.result.number}: ${n(sent.result.eggs)} eggs set in ${sent.result.incubatorName}, hatching ${dayWords(sent.result.hatchOn, today)}.`,
          ),
      },
    );

  // Nothing to set from, or nothing to set them in: say why, and where to go.
  const stop = !flocks.length
    ? {
        title: "No breeder flock",
        description:
          "Only a breeder flock's eggs hatch: a layer flock kept with cocks. Mark one as a breeder flock on its batch.",
        link: { href: "/batches", label: "Go to batches" },
      }
    : !incubators.length
      ? {
          title: "No incubator yet",
          description: "Add an incubator, with how many eggs it holds, then set eggs in it.",
          link: null,
        }
      : !daysLeft().length && flocks.length === 1
        ? {
            title: "No eggs to set",
            description: `No eggs from ${flock?.code} are logged in the last two weeks that aren't set already. Log the day's eggs first.`,
            link: { href: "/log", label: "Log the day" },
          }
        : null;
  if (stop)
    return (
      <FlowSheet
        title="Set eggs"
        help={<HelpLink screen="sheet:set-eggs" />}
        onClose={onClose}
        step="stop"
        order={["stop"]}
      >
        <EmptyState
          icon={<Egg />}
          title={stop.title}
          description={stop.description}
          action={
            stop.link ? (
              <Link href={stop.link.href} className="font-semibold text-brand-fg underline-offset-4 hover:underline">
                {stop.link.label}
              </Link>
            ) : undefined
          }
        />
      </FlowSheet>
    );

  const hatchOn = hatchDayOf(today);
  const sentence = `Set ${n(eggs)} eggs from ${flock?.code}, collected ${dayWords(collectedOn, today)}, in ${incubator?.name} today. They hatch on ${dayWords(hatchOn, today)}, and leave the egg stock now.`;

  return (
    <FlowSheet
      title="Set eggs"
      help={<HelpLink screen="sheet:set-eggs" />}
      onClose={() => !action.busy && onClose()}
      index={flow.index}
      count={order.length}
      step={flow.at}
      order={order}
      bar={
        <FlowBar
          onBack={flow.back && (() => go(order[flow.index - 1]))}
          busy={action.busy}
          problem={action.failure?.message ?? (tried ? blocker : undefined)}
          primary={
            flow.at === "confirm"
              ? { label: `Set ${n(eggs)} eggs`, onClick: set, loading: action.busy, icon: <CircleCheck /> }
              : flow.at === "eggs"
                ? nextAction(() => {
                    setTried(true);
                    if (!blocker) go(after("eggs"));
                  })
                : null
          }
        />
      }
    >
      {flow.at === "flock" && (
        <Question title="Which breeder flock are the eggs from?">
          <PickStep
            label="Search flocks"
            value={flockId}
            options={flocks.map((f) => {
              const left = daysLeft(f).reduce((t, d) => t + d.left, 0);
              return { id: f.id, title: f.code, detail: left ? `${n(left)} eggs to set` : "No eggs to set lately" };
            })}
            onPick={(id) => {
              pickFlock(id);
              const f = flocks.find((x) => x.id === id);
              go(daysLeft(f).length > 1 ? "day" : "eggs");
            }}
          />
        </Question>
      )}

      {flow.at === "day" && (
        <Question title="Which day's eggs?" hint="Eggs keep for setting up to two weeks.">
          <ChoiceStep
            value={collectedOn}
            options={daysLeft().map((d) => ({
              value: d.date,
              title: dayWords(d.date, today),
              detail: `${n(d.left)} eggs left (${trays(d.left)})`,
            }))}
            onChoose={(date) => {
              pickDay(date);
              go("eggs");
            }}
          />
        </Question>
      )}

      {flow.at === "eggs" && (
        <Question
          title="How many eggs?"
          hint={
            chosenDay
              ? `${n(chosenDay.left)} good eggs from ${dayWords(collectedOn, today)} are left to set (${trays(chosenDay.left)}).`
              : undefined
          }
        >
          <CountStep
            id="eggs"
            label="Eggs to set"
            unit="egg"
            value={eggs}
            onChange={setEggs}
            max={chosenDay?.left}
            invalid={tried && !!blocker}
          />
        </Question>
      )}

      {flow.at === "incubator" && (
        <Question title="Which incubator?">
          <ChoiceStep
            value={incubatorId}
            options={incubators.map((i) => ({
              value: i.id,
              title: i.name,
              detail: `Room for ${n(i.room)} of ${n(i.capacity)}`,
              // Never offered when it can't take them all.
              disabledReason: i.room < eggs ? `No room for ${n(eggs)}` : undefined,
            }))}
            onChoose={(id) => {
              setIncubatorId(id);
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
