"use client";

import * as React from "react";
import { CheckCircle2 } from "lucide-react";

import { type EnquiryState, enquire } from "@/app/site/contact/actions";
import { FARM_SIZES_LIST, WANT_CHOICES } from "@/lib/site/enquiry-choices";

/**
 * Book a walkthrough, ask a question, or talk about partnering: a few fields, then a plain promise of
 * what happens next. Works with no script (a Server Action); with it, errors show by each field and
 * the thank-you replaces the form. Carries the visit's campaign tags, as sign-up does.
 */
/** A field answers as it's filled: a tick once it holds a good answer (remodel R8). */
function markField(e: React.FormEvent<HTMLFormElement>) {
  const el = e.target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
  const field = el.closest?.(".s-field");
  if (field) field.toggleAttribute("data-ok", el.value.trim() !== "" && el.checkValidity());
}

export function EnquiryForm() {
  const [state, action, pending] = React.useActionState<EnquiryState, FormData>(enquire, { status: "idle" });
  const source = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    try {
      if (source.current) source.current.value = sessionStorage.getItem("fowlex.source") ?? "";
    } catch {
      // Nothing kept for the visit: the enquiry goes without it.
    }
  });

  if (state.status === "sent")
    return (
      <div className="s-form-done" role="status">
        <CheckCircle2 aria-hidden />
        <h3>Thank you{state.name ? `, ${state.name}` : ""}. We have it.</h3>
        <p>
          Someone from Fowlex will call or WhatsApp you the same working day (Monday to Saturday, 8am to 6pm WAT). Have
          your farm in mind: how many houses, birds and staff, and what you most want to fix.
        </p>
      </div>
    );

  const errors = state.status === "invalid" ? state.errors : {};
  const field = (name: keyof typeof errors) => ({
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? `enquiry-${name}-error` : undefined,
  });
  const error = (name: keyof typeof errors) =>
    errors[name] ? (
      <p className="s-field-error" id={`enquiry-${name}-error`}>
        {errors[name]}
      </p>
    ) : null;

  return (
    <form action={action} className="s-form" noValidate onInput={markField}>
      <fieldset className="s-wants">
        <legend>What would you like?</legend>
        {WANT_CHOICES.map((w, i) => (
          <label key={w.value} className="s-want">
            <input type="radio" name="want" value={w.value} defaultChecked={i === 0} />
            <strong>{w.label}</strong>
            <span>{w.hint}</span>
          </label>
        ))}
      </fieldset>
      <div className="s-form-row">
        <label className="s-field">
          <span>Your name</span>
          <input name="name" autoComplete="name" required {...field("name")} />
          {error("name")}
        </label>
        <label className="s-field">
          <span>Phone or WhatsApp</span>
          <input
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="0803 000 0000"
            required
            {...field("phone")}
          />
          {error("phone")}
        </label>
      </div>
      <div className="s-form-row">
        <label className="s-field">
          <span>
            Email <em>(optional)</em>
          </span>
          <input name="email" type="email" autoComplete="email" {...field("email")} />
          {error("email")}
        </label>
        <label className="s-field">
          <span>Your farm</span>
          <select name="farm" defaultValue="">
            <option value="">Choose one</option>
            {FARM_SIZES_LIST.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
      </div>
      <label className="s-field">
        <span>
          Anything we should know <em>(optional for a walkthrough)</em>
        </span>
        <textarea
          name="message"
          rows={4}
          placeholder="How many farms and houses, broilers or layers, what you'd like to fix first."
          {...field("message")}
        />
        {error("message")}
      </label>
      <input type="hidden" name="source" ref={source} defaultValue="" />
      {state.status === "busy" && (
        <p className="s-field-error" role="alert">
          {state.message}
        </p>
      )}
      <button type="submit" className="s-btn s-btn-go" disabled={pending}>
        {pending ? "Sending…" : "Send"}
      </button>
      <p className="s-form-small">
        We use your details only to reply to you. See our <a href="/privacy">privacy policy</a>.
      </p>
    </form>
  );
}
