"use client";

import * as React from "react";
import { Home, Truck } from "lucide-react";
import { apiRequest, asProblem, type AuthError } from "@/lib/auth/client";
import { priceEstimate } from "@/lib/shop/prices";
import { dayLabel, type OnlineOrderInput, validateOnlineOrder } from "@/lib/shop/rules";
import type { Offer, Placed } from "@/lib/shop/service";
import { cn } from "@/lib/utils";

import { Board } from "./board";
import { CallButton } from "./call-button";
import { Choice } from "./choice";
import { Confirmation } from "./confirmation";
import { DayPicker } from "./day-picker";
import { type Details, EMPTY, KEEP, birdsText, formatNaira, kg, newId, remembered, forgetDetails } from "./helpers";
import { PriceChoice } from "./price-choice";
import { BirdCounter } from "./bird-counter";
import { Step } from "./step";
import { WelcomeBack } from "./welcome-back";
import { Summary } from "./summary";
import { TextField } from "./text-field";

/**
 * The public order page: the farm's supply on a board at the top, then one form in three plain
 * steps (how many, when, who you are) with the total and the one button always in reach.
 */
export function OrderPage({ offer, today }: { offer: Offer; today: string }) {
  const firstDay = offer.days[0]?.date ?? today;
  const [birds, setBirds] = React.useState(Math.min(50, offer.days[0]?.birds ?? 0) || 0);
  const [date, setDate] = React.useState(firstDay);
  const [delivery, setDelivery] = React.useState(false);
  const [priceId, setPriceId] = React.useState(offer.prices[0]?.id ?? "");
  const [details, setDetails] = React.useState<Details>(EMPTY);
  const [returning, setReturning] = React.useState(false);
  const [notes, setNotes] = React.useState("");
  const [noteOpen, setNoteOpen] = React.useState(false);
  const [allDays, setAllDays] = React.useState(false);
  const [submitted, setSubmitted] = React.useState(false);
  const [sending, setSending] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [placed, setPlaced] = React.useState<Placed | null>(null);
  const requestId = React.useRef(newId());
  const trap = React.useRef<HTMLInputElement>(null);

  // On a phone the order bar is pinned to the bottom: whatever is scrolled to (the next field, an
  // error) stops above it, not under it.
  React.useEffect(() => {
    const html = document.documentElement;
    html.style.scrollPaddingBottom = "10rem";
    return () => {
      html.style.scrollPaddingBottom = "";
    };
  }, []);

  // A returning customer's details, from this phone. Read after the page has drawn.
  React.useEffect(() => {
    const saved = remembered();
    if (saved?.name) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- storage is only readable in the browser
      setDetails(saved);
      setReturning(true);
    }
  }, []);

  const day = offer.days.find((d) => d.date === date) ?? offer.days[0];
  const max = day?.birds ?? 0;
  const values: OnlineOrderInput = { birds, date, delivery, ...details, notes };
  const errors = validateOnlineOrder(values, { delivers: offer.delivers });
  if (birds > max)
    errors.birds = `We have ${birdsText(max)} for ${dayLabel(date, today).toLowerCase() === "today" ? "today" : "that day"}.`;
  const show = (f: keyof OnlineOrderInput) =>
    failure?.field === f ? failure.message : submitted ? errors[f] : undefined;
  const option = offer.prices.find((p) => p.id === priceId) ?? offer.prices[0];
  const total = priceEstimate(option, birds, offer.weightGrams);
  const exact = option.pricing === "perBird";
  const set = (k: keyof Details, v: string) => setDetails((d) => ({ ...d, [k]: v }));

  const place = async () => {
    setSubmitted(true);
    setFailure(null);
    const first = (["birds", "date", "delivery", "address", "name", "phone", "email", "business"] as const).find(
      (f) => errors[f],
    );
    if (first) {
      document.getElementById(`order-${first}`)?.focus();
      document.getElementById(`order-${first}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    setSending(true);
    try {
      const done = await apiRequest<Placed>(`/api/public/shop/${offer.slug}/orders`, "POST", {
        ...values,
        priceId: option.id,
        requestId: requestId.current,
        website: trap.current?.value ?? "",
      });
      try {
        window.localStorage.setItem(KEEP, JSON.stringify(details));
      } catch {
        // Private browsing: they'll type it again next time.
      }
      setPlaced(done);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      const problem = asProblem(e);
      setFailure(problem);
      if (problem.field)
        document.getElementById(`order-${problem.field}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
    } finally {
      setSending(false);
    }
  };

  if (placed)
    return (
      <Confirmation
        placed={placed}
        today={today}
        onAgain={() => {
          requestId.current = newId();
          setPlaced(null);
          setSubmitted(false);
          setNotes("");
          setReturning(true);
        }}
      />
    );

  return (
    <div className="min-h-dvh bg-canvas text-fg">
      <Board offer={offer} today={today} />

      {offer.days.length === 0 ? (
        <section className="mx-auto max-w-xl px-4 py-12 text-center">
          <h2 className="text-xl font-bold text-fg-heading">Everything is spoken for right now</h2>
          <p className="mt-2 text-fg-muted">New birds are on the way. Call us and we&apos;ll keep some for you.</p>
          {offer.farm.phone && <CallButton phone={offer.farm.phone} name={offer.farm.name} className="mt-6" />}
        </section>
      ) : (
        <div className="mx-auto grid max-w-5xl grid-cols-[minmax(0,1fr)] gap-8 px-4 pb-40 pt-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:pb-16 lg:pt-12">
          <form
            noValidate
            className="min-w-0 space-y-10"
            onSubmit={(e) => {
              e.preventDefault();
              void place();
            }}
          >
            <Step n={1} title="How many birds?">
              <BirdCounter birds={birds} max={max} invalid={!!show("birds")} onBirds={setBirds} />
              <p
                id="order-birds-note"
                className={cn(
                  "mt-3 text-center text-sm",
                  show("birds") ? "font-medium text-danger-fg" : "text-fg-muted",
                )}
              >
                {show("birds") ??
                  (birds
                    ? `About ${kg(birds * offer.weightGrams)} of chicken, ${exact ? "" : "about "}${formatNaira(total)}`
                    : "Tap a number, or type it")}
              </p>
              {offer.prices.length > 1 && (
                <>
                  <p id="which-birds" className="mt-6 text-sm font-semibold text-fg-heading">
                    Which birds?
                  </p>
                  <div
                    role="radiogroup"
                    aria-labelledby="which-birds"
                    id="order-priceId"
                    className="mt-2 grid gap-2 sm:grid-cols-2"
                  >
                    {offer.prices.map((p) => (
                      <PriceChoice
                        key={p.id}
                        price={p}
                        weightGrams={offer.weightGrams}
                        checked={option.id === p.id}
                        onClick={() => setPriceId(p.id)}
                      />
                    ))}
                  </div>
                </>
              )}
            </Step>

            <Step n={2} title="When?">
              <DayPicker
                days={offer.days}
                allDays={allDays}
                onAllDays={() => setAllDays(true)}
                date={date}
                birds={birds}
                onDate={setDate}
                onBirds={setBirds}
                today={today}
              />
              <div
                role="radiogroup"
                aria-label="Collect or deliver"
                id="order-delivery"
                className="mt-4 grid grid-cols-2 gap-2"
              >
                <Choice
                  checked={!delivery}
                  onClick={() => setDelivery(false)}
                  icon={<Home />}
                  title="I'll collect"
                  detail="From the farm"
                />
                {offer.delivers ? (
                  <Choice
                    checked={delivery}
                    onClick={() => setDelivery(true)}
                    icon={<Truck />}
                    title="Deliver to me"
                    detail="We'll confirm the cost"
                  />
                ) : (
                  <p className="flex items-center rounded-xl border border-dashed border-line px-4 text-sm text-fg-muted">
                    We don&apos;t deliver yet
                  </p>
                )}
              </div>
              {delivery && (
                <TextField
                  id="order-address"
                  label="Where should we deliver?"
                  value={details.address}
                  onChange={(v) => set("address", v)}
                  error={show("address")}
                  multiline
                  autoComplete="street-address"
                  placeholder="12 Allen Avenue, Ikeja"
                />
              )}
            </Step>

            <Step n={3} title="Your details">
              {returning && details.name && (
                <WelcomeBack
                  name={details.name}
                  onNotYou={() => {
                    setDetails(EMPTY);
                    setReturning(false);
                    forgetDetails();
                  }}
                />
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField
                  id="order-name"
                  label="Your name"
                  value={details.name}
                  onChange={(v) => set("name", v)}
                  error={show("name")}
                  autoComplete="name"
                />
                <TextField
                  id="order-phone"
                  label="Phone number"
                  hint="We call to confirm"
                  value={details.phone}
                  onChange={(v) => set("phone", v)}
                  error={show("phone")}
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="0803 123 4567"
                />
                <TextField
                  id="order-business"
                  label="Business name"
                  hint="If you're buying for a restaurant, lounge or hotel"
                  value={details.business}
                  onChange={(v) => set("business", v)}
                  error={show("business")}
                  autoComplete="organization"
                />
                <TextField
                  id="order-email"
                  label="Email"
                  hint="For your receipt"
                  value={details.email}
                  onChange={(v) => set("email", v)}
                  error={show("email")}
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                />
              </div>
              {noteOpen ? (
                <TextField
                  id="order-notes"
                  label="Anything else?"
                  value={notes}
                  onChange={setNotes}
                  error={show("notes")}
                  multiline
                  placeholder="Please call before you come"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setNoteOpen(true)}
                  className="focus-ring rounded text-sm font-semibold text-brand-fg"
                >
                  Add a note for the farm
                </button>
              )}
              {/* Never shown: only scripts fill it in. */}
              <input
                ref={trap}
                name="website"
                tabIndex={-1}
                autoComplete="off"
                aria-hidden
                className="absolute -left-[9999px] h-0 w-0 opacity-0"
              />
            </Step>

            <Summary
              className="lg:hidden"
              birds={birds}
              day={date ? dayLabel(date, today) : ""}
              delivery={delivery}
              total={total}
              exact={exact}
              sending={sending}
              failure={failure && !failure.field ? failure.message : null}
              floating
            />
          </form>

          <aside className="hidden lg:block">
            <div className="sticky top-6">
              <Summary
                birds={birds}
                day={date ? dayLabel(date, today) : ""}
                delivery={delivery}
                total={total}
                exact={exact}
                sending={sending}
                failure={failure && !failure.field ? failure.message : null}
                onPlace={() => void place()}
              />
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
