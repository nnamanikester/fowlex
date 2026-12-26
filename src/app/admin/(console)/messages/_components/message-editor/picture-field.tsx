"use client";

import * as React from "react";
import { ImagePlus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { type Picture } from "@/lib/messages/content";

import { upload } from "./helpers";

/** A picture: upload one (shrunk first), replace or remove it, and say what it shows. */
export function PictureField({
  id,
  picture,
  onChange,
  onProblem,
  error,
}: {
  id: string;
  picture: Picture | null;
  onChange: (p: Picture | null) => void;
  onProblem: (message: string) => void;
  error: string | null;
}) {
  const [busy, setBusy] = React.useState(false);
  const input = React.useRef<HTMLInputElement>(null);
  return (
    <div className="space-y-2">
      <input
        ref={input}
        id={id}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        aria-label="Picture"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setBusy(true);
          try {
            onChange({ ...(await upload(file)), alt: picture?.alt ?? "" });
          } catch (err) {
            onProblem((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      />
      {picture ? (
        <div className="flex items-start gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- the picture just uploaded */}
          <img
            src={picture.url}
            alt=""
            className="aspect-[16/10] w-32 shrink-0 rounded-lg border border-line object-cover"
          />
          <div className="min-w-0 flex-1 space-y-2">
            <Input
              aria-label="What the picture shows"
              placeholder="What the picture shows"
              value={picture.alt}
              maxLength={200}
              onChange={(e) => onChange({ ...picture, alt: e.target.value })}
            />
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" loading={busy} onClick={() => input.current?.click()}>
                Replace
              </Button>
              <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
                <X aria-hidden /> Remove picture
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <Button size="sm" variant="secondary" loading={busy} onClick={() => input.current?.click()}>
          <ImagePlus aria-hidden /> Add a picture
        </Button>
      )}
      <p className="text-xs text-fg-muted">JPEG, PNG or WebP, up to 5 MB. Wide pictures (16:10) fit best.</p>
      {error && <p className="text-sm text-danger-fg">{error}</p>}
    </div>
  );
}
