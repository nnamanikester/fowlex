"use client";

import { Field } from "@/components/auth";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { LINK_SCREENS, type MessageContent } from "@/lib/messages/content";

/** A notice's link: none, a screen in the app by name, or a web address. */
export function LinkField({
  link,
  onChange,
  error,
}: {
  link: MessageContent["link"];
  onChange: (l: MessageContent["link"]) => void;
  error: string | null;
}) {
  const mode = !link ? "none" : link.href.startsWith("/") ? "screen" : "web";
  return (
    <div className="space-y-3">
      <Segmented
        label="Link"
        value={mode}
        onChange={(m) =>
          onChange(
            m === "none"
              ? null
              : { label: link?.label ?? "", href: m === "screen" ? LINK_SCREENS[0].href : "https://" },
          )
        }
        options={[
          { value: "none", label: "No link" },
          { value: "screen", label: "A screen in the app" },
          { value: "web", label: "A web address" },
        ]}
      />
      {link && (
        <div className="grid gap-3 sm:grid-cols-2">
          {mode === "screen" ? (
            <Field id="link-screen" label="Screen">
              {(a11y) => (
                <select
                  {...a11y}
                  value={link.href}
                  onChange={(e) => onChange({ ...link, href: e.target.value })}
                  className="focus-ring h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm"
                >
                  {LINK_SCREENS.map((s) => (
                    <option key={s.href} value={s.href}>
                      {s.label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          ) : (
            <Field id="link-href" label="Web address" hint="https only.">
              {(a11y) => (
                <Input {...a11y} value={link.href} onChange={(e) => onChange({ ...link, href: e.target.value })} />
              )}
            </Field>
          )}
          <Field id="link-label" label="Link words" hint={'Like "See the new report".'}>
            {(a11y) => (
              <Input
                {...a11y}
                value={link.label}
                maxLength={40}
                onChange={(e) => onChange({ ...link, label: e.target.value })}
              />
            )}
          </Field>
        </div>
      )}
      {error && <p className="text-sm text-danger-fg">{error}</p>}
    </div>
  );
}
