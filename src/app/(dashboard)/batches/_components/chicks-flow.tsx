"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Banknote, CircleCheck, CreditCard, HandCoins, Landmark, Send, Warehouse } from "lucide-react";
import { toast } from "sonner";

import { keep, n, newRequestId, PickupDay, read, weekday } from "./chick-steps";
import { ChickDetails, type Rare } from "./chick-details";
import { HouseStep } from "./house-step";
import { PlacementCheck } from "./placement-check";
import {
  AmountStep,
  ChoiceStep,
  ConfirmSentence,
  CountStep,
  FlowBar,
  FlowSheet,
  MoreDetail,
  nextAction,
  type Option,
  PickStep,
  Question,
  useFlow,
  YesNo,
  useAdded,
} from "@/components/flow";
import { useFlows } from "@/components/flow/frame";
import { Field } from "@/components/auth";
import { useFarmChoice } from "@/components/farm-choice";
import { HelpLink } from "@/components/help/help-link";
import { EmptyState } from "@/components/kit";
import { Input } from "@/components/ui/input";
import { type AuthError, apiRequest } from "@/lib/auth/client";
import {
  BATCH_TYPE_LABELS,
  type BatchInput,
  type BatchType,
  BREEDS,
  DEFAULTS,
  LAYER_BREEDS,
  LAYER_DEFAULTS,
} from "@/lib/batches/rules";
import type { BatchView, PlacementWarning } from "@/lib/batches/service";
import { dayWords, naira } from "@/lib/flows/words";
import type { HouseView } from "@/lib/houses/service";
import { useFeature } from "@/lib/workspace";

export type Hatchery = { id: string; name: string; chicks: boolean; payable?: boolean };
type Mode = "place" | "book";
type Paid = "paystack" | "transfer" | "cash" | "pos" | "later";
type Step =
  "farm" | "type" | "house" | "count" | "breed" | "same" | "hatchery" | "price" | "pickup" | "paid" | "confirm";

const OTHER = "other";
/** How the chicks were last paid for, kept on this phone to choose it next time. */
const METHOD_KEY = "fowlex.chicks.method";
const WORDS: Record<Paid, string> = {
  paystack: "paid now through Paystack",
  transfer: "paid by transfer",
  cash: "paid in cash",
  pos: "paid by POS",
  later: "still owed",
};
/** A batch's targets: the last batch of that kind's, else the usual. */
const targetsOf = (type: BatchType, last: BatchView | null) => {
  const like = last?.type === type ? last : null;
  return {
    targetSellAgeDays: like?.targetSellAgeDays ?? DEFAULTS.targetSellAgeDays,
    targetWeightGrams: like?.targetWeightGrams ?? DEFAULTS.targetWeightGrams,
    pointOfLayAgeDays: like?.pointOfLayAgeDays ?? LAYER_DEFAULTS.pointOfLayAgeDays,
    layWeeks: like?.layWeeks ?? LAYER_DEFAULTS.layWeeks,
  };
};

/**
 * Chicks going in (`place`: chicks already on the farm) or booked to pick up later (`book`), one
 * question a screen (docs/flows.md): the farm while every farm is in view, the house (only the
 * empty ones, the rest when asked for), how many, then "Same as last time?" (the last batch's
 * hatchery and price, one tap), the pick-up day for a booking, paid or owed, and one sentence to
 * confirm. The kind, breed and targets come from the last batch; they and the rare things sit under
 * "More detail", and a breeder flock with cocks opens the full form (`onFull`). The chicks' cost is
 * recorded as the batch's expense with it; paying now through Paystack goes straight on to it.
 */
export function ChicksFlow({
  mode,
  houses: given,
  hatcheries,
  last,
  today,
  canPay,
  canManageHouses,
  onClose,
  onFull,
  onSaved,
}: {
  mode: Mode;
  /** The houses; each says its farm while every farm is in view. */
  houses: (HouseView & { farmId?: string })[];
  hatcheries: Hatchery[];
  /** The latest batch, to start from its kind, hatchery, price, breed and targets. */
  last: BatchView | null;
  today: string;
  canPay: boolean;
  canManageHouses: boolean;
  onClose: () => void;
  /** The full form, filled in with the answers so far (a breeder flock with cocks). */
  onFull?: (defaults: Partial<BatchInput>) => void;
  /** The new batch, for whatever opened this (the flow host): it says so and refreshes instead. */
  onSaved?: (batch: BatchView, message: string) => void;
}) {
  const router = useRouter();
  const book = mode === "book";
  const choice = useFarmChoice();
  // A house added from "Which house?" is chosen at once; with none, the question adds the first.
  const [houses, keepHouse] = useAdded(given);
  const flows = useFlows();
  const addsHouses = canManageHouses && flows.can("house");
  const online = useFeature("online_payments");
  const usable = houses.filter((h) => h.status !== "retired" && (!choice.asks || h.farmId === choice.farmId));

  const [type, setType] = React.useState<BatchType | null>(last?.type ?? null);
  const [houseId, setHouseId] = React.useState<string | null>(null);
  const lastCount = last ? (last.bookedChicks ?? last.delivered - last.freeExtras) : 0;
  const [count, setCount] = React.useState(lastCount);
  const [breed, setBreed] = React.useState(last?.breed ?? "");
  // Last time's hatchery and price, when there was a last time to go by.
  const lastHatchery = last
    ? last.supplierId && hatcheries.some((h) => h.id === last.supplierId)
      ? { id: last.supplierId, name: hatcheries.find((h) => h.id === last.supplierId)!.name }
      : last.supplierName
        ? { id: null, name: last.supplierName }
        : null
    : null;
  const sameOffered = !!last && !!lastHatchery && Number.isFinite(last.pricePerChickKobo);
  const [same, setSame] = React.useState<boolean | null>(null);
  const [hatcheryId, setHatcheryId] = React.useState<string | null>(lastHatchery?.id ?? null);
  const [hatcheryName, setHatcheryName] = React.useState(lastHatchery && !lastHatchery.id ? lastHatchery.name : "");
  const [someoneElse, setSomeoneElse] = React.useState(!!lastHatchery && !lastHatchery.id);
  const [price, setPrice] = React.useState<number | null>(last?.pricePerChickKobo ?? null);
  const [pickupOn, setPickupOn] = React.useState<string | null>(null);
  const [usualMethod] = React.useState(() => {
    const kept = read(METHOD_KEY);
    return ["transfer", "cash", "pos", "later"].includes(kept ?? "") ? (kept as Paid) : null;
  });
  const [method, setMethod] = React.useState<Paid | null>(usualMethod);
  // The rare things, under More detail.
  const [targets, setTargets] = React.useState(() => targetsOf(last?.type ?? "broiler", last));
  const [rare, setRare] = React.useState<Rare>({ placedOn: today, dead: 0, extras: 0, age: 0, notes: "" });
  const { placedOn } = rare;
  const [detail, setDetail] = React.useState(false);

  const [tried, setTried] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [warnings, setWarnings] = React.useState<PlacementWarning[] | null>(null);
  const [requestId] = React.useState(newRequestId);

  const chosen = hatcheries.find((h) => h.id === hatcheryId);
  const hatcheryWords = chosen?.name ?? hatcheryName.trim();
  const payable = canPay && online && !!chosen?.payable;
  const paid: Paid | null = method === "paystack" && !payable ? null : method;
  const house = usable.find((h) => h.id === houseId);
  const layer = type === "layer";

  const order: Step[] = [
    ...(choice.asks ? (["farm"] as const) : []),
    ...(last ? [] : (["type"] as const)),
    "house",
    "count",
    ...(last?.breed ? [] : (["breed"] as const)),
    ...(sameOffered ? (["same"] as const) : []),
    ...(sameOffered && same !== false ? [] : (["hatchery", "price"] as const)),
    ...(book ? (["pickup"] as const) : []),
    "paid",
    "confirm",
  ];
  const flow = useFlow(order);
  const go = (step: Step) => {
    setTried(false);
    setFailure(null);
    setWarnings(null);
    flow.go(step);
  };
  const after = (step: Step) => order[order.indexOf(step) + 1];
  const back = flow.back
    ? () => {
        setTried(false);
        setFailure(null);
        setWarnings(null);
        flow.back!();
      }
    : null;

  const pickType = (t: BatchType) => {
    setType(t);
    setTargets(targetsOf(t, last));
    // A breed of the other kind doesn't carry over.
    if ((t === "layer" ? BREEDS : LAYER_BREEDS).includes(breed)) setBreed("");
  };

  const total = price !== null ? count * price : null;
  const what = `${n(count)} ${breed.trim() ? `${breed.trim()} ` : ""}chick${count === 1 ? "" : "s"}`;
  const from = hatcheryWords ? ` from ${hatcheryWords}` : "";
  const cost =
    price === null
      ? ""
      : price === 0
        ? ", free"
        : `, ${naira(price)} each: ${naira(total!)}, ${paid ? (paid === "later" && hatcheryWords ? `still owed to ${hatcheryWords}` : WORDS[paid]) : ""}`;
  const into = house ? house.name : "the house";
  const sentence = book
    ? `Booked ${what}${from}${cost}. Pick them up ${pickupOn ? weekday(pickupOn) : ""}, into ${into}.`
    : `${what.replace(/^./, (c) => c.toUpperCase())}${from} go into ${into} ${placedOn === today ? "today" : `on ${dayWords(placedOn, today)}`}${cost}.`;

  const blocker: Partial<Record<Step, string>> = {
    count: count > 0 ? undefined : book ? "Say how many chicks you're booking." : "Say how many chicks came.",
    breed: breed.trim() ? undefined : "Choose the breed, or type it.",
    hatchery: hatcheryId || hatcheryName.trim() ? undefined : "Type the hatchery's name.",
    price: price !== null ? undefined : "Type what one chick costs (0 if they were free).",
    pickup: pickupOn ? undefined : "Choose the day you'll pick them up.",
    confirm: breed.trim() ? undefined : "Say the breed under More detail.",
  };
  const next = () => {
    setTried(true);
    if (blocker[flow.at]) return;
    go(after(flow.at));
  };

  const body = (confirm: boolean) => ({
    ...(book && { booking: true }),
    type: type ?? "broiler",
    houseId,
    placedOn: book ? pickupOn : placedOn,
    breed: breed.trim(),
    delivered: book ? count : count + rare.extras,
    deadOnArrival: book ? 0 : rare.dead,
    freeExtras: book ? 0 : rare.extras,
    pricePerChickKobo: price ?? Number.NaN,
    supplierId: chosen ? chosen.id : null,
    supplierName: hatcheryWords,
    ageAtPlacementDays: book ? 0 : rare.age,
    ...targets,
    notes: rare.notes.trim(),
    chicksPaidBy: paid === "paystack" ? "later" : paid,
    confirm,
    requestId,
  });

  const save = async (confirm = false) => {
    if (blocker.confirm) {
      setTried(true);
      setDetail(true);
      return;
    }
    if (!paid || !houseId) return;
    setBusy(true);
    setFailure(null);
    try {
      const saved = await apiRequest<BatchView>("/api/batches", "POST", body(confirm), { farm: choice.farm });
      if (paid !== "paystack") keep(METHOD_KEY, paid);
      const message = book
        ? `${saved.code} booked: ${n(count)} chicks to pick up ${weekday(pickupOn!)}.`
        : `${saved.code} placed: ${n(saved.placed)} birds in ${saved.houseName}.`;
      if (onSaved && paid !== "paystack") return onSaved(saved, message);
      toast.success(message);
      router.refresh();
      onClose();
      // Paying now through Paystack: straight on to it.
      if (paid === "paystack" && saved.chickExpense) router.push(`/expenses?open=${saved.chickExpense.id}&pay=1`);
    } catch (e) {
      const err = e as AuthError;
      if (err.code === "needs_confirmation") setWarnings((err.details as { warnings: PlacementWarning[] }).warnings);
      else setFailure(err);
    } finally {
      setBusy(false);
    }
  };

  const title = book ? "Book chicks" : "Chicks go in";
  const help = <HelpLink screen={book ? "sheet:book-batch" : "sheet:chicks-in"} />;

  if (!houses.length && !addsHouses)
    return (
      <FlowSheet title={title} help={help} onClose={onClose} step="none" order={["none"]}>
        <EmptyState
          icon={<Warehouse />}
          title="Add a house first"
          description={
            canManageHouses
              ? "Chicks go into a house. Add your houses, with how many birds each holds."
              : "Chicks go into a house. Ask an owner to add the farm's houses in Settings."
          }
          action={
            canManageHouses ? (
              <Link href="/settings/houses" className="font-semibold text-brand-fg underline">
                Add houses
              </Link>
            ) : undefined
          }
        />
      </FlowSheet>
    );

  const paidOptions: Option<Paid>[] = [
    // Offered only when it can work: an owner, online payments, a hatchery with a checked bank account.
    ...(payable
      ? [
          {
            value: "paystack" as const,
            title: "Pay now with Paystack",
            detail: `To ${chosen!.name}'s account. You confirm next.`,
            icon: <Send aria-hidden />,
          },
        ]
      : []),
    { value: "transfer", title: "Paid by transfer", detail: "From your own bank app", icon: <Landmark aria-hidden /> },
    { value: "cash", title: "Paid in cash", icon: <Banknote aria-hidden /> },
    { value: "pos", title: "Paid by POS", icon: <CreditCard aria-hidden /> },
    {
      value: "later",
      title: "Still owed",
      detail: "Shows as owed to the hatchery until it's paid",
      icon: <HandCoins aria-hidden />,
    },
  ];

  const problem = failure?.message ?? (tried ? blocker[flow.at] : undefined);
  const primary =
    flow.at === "confirm"
      ? {
          label: paid === "paystack" ? `Next: pay ${naira(total ?? 0)}` : book ? "Book chicks" : `Put ${n(count)} in`,
          onClick: () => void save(),
          loading: busy,
          icon: paid === "paystack" ? <Send /> : <CircleCheck />,
        }
      : ["count", "breed", "hatchery", "price", "pickup"].includes(flow.at)
        ? nextAction(next)
        : null;
  const pathKnown = !sameOffered || same !== null;

  return (
    <FlowSheet
      title={title}
      help={help}
      onClose={() => !busy && onClose()}
      index={flow.index}
      count={pathKnown ? order.length : null}
      step={flow.at}
      order={order}
      bar={
        warnings ? (
          <PlacementCheck
            warnings={warnings}
            busy={busy}
            goLabel={book ? "Book anyway" : "Put them in anyway"}
            onBack={() => setWarnings(null)}
            onGo={() => void save(true)}
          />
        ) : (
          <FlowBar onBack={back} primary={primary} problem={problem} busy={busy} />
        )
      }
    >
      {flow.at === "farm" && (
        <Question title="Which farm are they for?">
          <ChoiceStep
            value={choice.farmId || null}
            options={choice.farms.map((f) => ({ value: f.id, title: f.name }))}
            onChoose={(id) => {
              choice.setFarmId(id);
              setHouseId(null);
              go(after("farm"));
            }}
          />
        </Question>
      )}

      {flow.at === "type" && (
        <Question title="What are the chicks for?">
          <ChoiceStep<BatchType>
            value={type}
            options={[
              { value: "broiler", title: `${BATCH_TYPE_LABELS.broiler}`, detail: "Grown for meat" },
              { value: "layer", title: `${BATCH_TYPE_LABELS.layer}`, detail: "Kept for eggs" },
            ]}
            onChoose={(t) => {
              pickType(t);
              go("house");
            }}
          />
        </Question>
      )}

      {flow.at === "house" && (
        <Question title={book ? "Which house will they go into?" : "Which house are they going into?"}>
          {usable.length || addsHouses ? (
            <HouseStep
              value={houseId}
              houses={usable.map((h) => ({ id: h.id, name: h.name, birds: h.occupied, capacity: h.capacity }))}
              onPick={(id) => {
                setHouseId(id);
                go("count");
              }}
              add={{
                kind: "house",
                ...(choice.asks && choice.farm && { prefill: { farm: choice.farm } }),
                onAdded: (h) => {
                  keepHouse({ ...h, ...(choice.asks && { farmId: choice.farmId }) });
                  setHouseId(h.id);
                  go("count");
                },
              }}
            />
          ) : (
            <p className="text-base text-fg-muted">This farm has no houses yet.</p>
          )}
        </Question>
      )}

      {flow.at === "count" && (
        <Question
          title={book ? "How many chicks are you booking?" : "How many chicks came?"}
          hint={
            book
              ? "The chicks you pay for."
              : last
                ? `The chicks you paid for. Last time: ${n(lastCount)}.`
                : "The chicks you paid for. Free extras and any dead on arrival go under More detail at the end."
          }
        >
          <CountStep
            id="count"
            label="Chicks"
            unit="chick"
            value={count}
            onChange={setCount}
            max={1_000_000}
            invalid={tried && !!blocker.count}
          />
        </Question>
      )}

      {flow.at === "breed" && (
        <Question title="Which breed?">
          <div className="space-y-4">
            <PickStep
              label="Search breeds"
              value={breed}
              options={(layer ? LAYER_BREEDS : BREEDS).map((b) => ({ id: b, title: b }))}
              onPick={(b) => {
                setBreed(b);
                go(after("breed"));
              }}
            />
            <Field id="breed" label="Another breed">
              {(a11y) => (
                <Input
                  {...a11y}
                  value={(layer ? LAYER_BREEDS : BREEDS).includes(breed) ? "" : breed}
                  maxLength={60}
                  placeholder={layer ? "Nera Black" : "Sasso"}
                  onChange={(e) => setBreed(e.target.value)}
                />
              )}
            </Field>
          </div>
        </Question>
      )}

      {flow.at === "same" && lastHatchery && (
        <Question title="Same as last time?">
          <YesNo
            value={same}
            yes={`Yes: ${lastHatchery.name}, ${naira(last!.pricePerChickKobo)} a chick`}
            yesDetail={count > 0 ? `${naira(count * last!.pricePerChickKobo)} for ${n(count)} chicks` : undefined}
            no="No, a different hatchery or price"
            onAnswer={(yes) => {
              setSame(yes);
              if (yes) {
                setHatcheryId(lastHatchery.id);
                setSomeoneElse(!lastHatchery.id);
                setHatcheryName(lastHatchery.id ? "" : lastHatchery.name);
                setPrice(last!.pricePerChickKobo);
                go(book ? "pickup" : "paid");
              } else go("hatchery");
            }}
          />
        </Question>
      )}

      {flow.at === "hatchery" && (
        <Question title="Which hatchery are they from?">
          <div className="space-y-4">
            {hatcheries.length > 0 && (
              <PickStep
                label="Search hatcheries"
                value={hatcheryId ?? (someoneElse ? OTHER : null)}
                usual={lastHatchery?.id ?? null}
                options={[
                  ...[...hatcheries]
                    .sort((a, b) => Number(b.chicks) - Number(a.chicks) || a.name.localeCompare(b.name))
                    .map((h) => ({ id: h.id, title: h.name, detail: h.chicks ? "Sells chicks" : undefined })),
                  { id: OTHER, title: "Someone else", detail: "Not a saved supplier: type the name" },
                ]}
                onPick={(id) => {
                  setSomeoneElse(id === OTHER);
                  if (id === OTHER) return setHatcheryId(null);
                  setHatcheryId(id);
                  setHatcheryName("");
                  go("price");
                }}
              />
            )}
            {(!hatcheries.length || someoneElse) && (
              <Field id="hatcheryName" label="The hatchery's name">
                {(a11y) => (
                  <Input
                    {...a11y}
                    value={hatcheryName}
                    maxLength={80}
                    placeholder="Amo Byng"
                    onChange={(e) => setHatcheryName(e.target.value)}
                  />
                )}
              </Field>
            )}
          </div>
        </Question>
      )}

      {flow.at === "price" && (
        <Question
          title="What does one chick cost?"
          hint={
            total !== null && price
              ? `${naira(total)} for ${n(count)} chicks.`
              : "Hatcheries price by the chick: 0 if they were free."
          }
        >
          <AmountStep
            id="pricePerChickKobo"
            label="Price for one chick"
            value={price}
            onChange={setPrice}
            usualKobo={last?.pricePerChickKobo ?? null}
            invalid={tried && !!blocker.price}
          />
        </Question>
      )}

      {flow.at === "pickup" && (
        <Question title="When will you pick them up?">
          <PickupDay today={today} value={pickupOn} onChange={setPickupOn} />
        </Question>
      )}

      {flow.at === "paid" && (
        <Question title="Are the chicks paid for?" hint="Recorded under Expenses as the batch's chicks.">
          <ChoiceStep
            options={paidOptions}
            value={paid}
            usual={usualMethod}
            onChoose={(m) => {
              setMethod(m);
              go("confirm");
            }}
          />
        </Question>
      )}

      {flow.at === "confirm" && (
        <Question title="Is this right?">
          <div className="space-y-4">
            <ConfirmSentence>{sentence}</ConfirmSentence>
            <MoreDetail open={detail} onOpenChange={setDetail}>
              <ChickDetails
                book={book}
                today={today}
                type={type ?? "broiler"}
                onType={pickType}
                breed={breed}
                onBreed={setBreed}
                rare={rare}
                onRare={setRare}
                targets={targets}
                onTargets={setTargets}
                onFull={
                  onFull &&
                  (() =>
                    onFull({
                      type: "layer",
                      houseId: houseId ?? "",
                      placedOn: rare.placedOn,
                      breed: breed.trim(),
                      delivered: count + rare.extras,
                      deadOnArrival: rare.dead,
                      freeExtras: rare.extras,
                      pricePerChickKobo: price ?? Number.NaN,
                      supplierId: chosen?.id ?? null,
                      supplierName: hatcheryWords,
                      ageAtPlacementDays: rare.age,
                      ...targets,
                      breeder: true,
                      notes: rare.notes.trim(),
                    }))
                }
              />
            </MoreDetail>
          </div>
        </Question>
      )}
    </FlowSheet>
  );
}
