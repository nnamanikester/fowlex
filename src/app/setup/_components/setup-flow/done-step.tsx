"use client";

import * as React from "react";
import { ViewTransition } from "react";
import { HandCoins, Home, Send, Smartphone, Warehouse } from "lucide-react";
import { HomeScreenRow } from "@/components/install/home-screen-row";

import { SUMMARY } from "./helpers";
import { type Setup } from "./use-setup";
import { Summary } from "./summary";

/** Setup's "done" screen: what it asks. */
export function DoneStep({ s }: { s: Setup }) {
  const { view, choice, order } = s;
  return (
    <>
      {/* The summary becomes the getting-started card on the Overview: one thing, moving. */}
      {/* On a phone: the app on the home screen, above the fold, arriving after the title. */}
      <HomeScreenRow className="mb-5" style={{ "--ob-i": 3 } as React.CSSProperties} />
      <ViewTransition name="farm-ready" share="morph" default="none">
        <ul className="ob-assemble space-y-2.5">
          <Summary done icon={Warehouse} text={`${view.farm?.name}${view.farm?.state ? `, ${view.farm.state}` : ""}`} />
          <Summary
            done
            icon={Home}
            text={`${view.houses.length} house${view.houses.length === 1 ? "" : "s"}, ${view.houses
              .reduce((n, h) => n + h.capacity, 0)
              .toLocaleString("en-NG")} birds in all`}
          />
          {order
            .filter((s) => SUMMARY[s])
            .map((s) => {
              const skipped = view.skipped.includes(s);
              return (
                <Summary
                  key={s}
                  done={!skipped}
                  icon={SUMMARY[s]!.icon}
                  text={skipped ? SUMMARY[s]!.skipped : SUMMARY[s]!.done}
                />
              );
            })}
          {choice === "online" ? (
            <Summary
              done={!!view.payments.bank && view.payments.pinSet}
              icon={Smartphone}
              text={
                view.payments.bank && view.payments.pinSet
                  ? "Online payments, into your wallet"
                  : "Online payments: bank account or PIN still to add"
              }
            />
          ) : (
            <Summary done icon={HandCoins} text="You record payments yourself" />
          )}
          <Summary
            done={view.team.invites.length > 0}
            icon={Send}
            text={
              view.team.invites.length
                ? `${view.team.invites.length} ${view.team.invites.length === 1 ? "person" : "people"} invited`
                : "Your team: skipped"
            }
          />
        </ul>
      </ViewTransition>
    </>
  );
}
