"use client";

import { Field } from "@/components/auth";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { ASSET_KIND_LABELS, ASSET_KINDS, type AssetKind, DEFAULT_LIFE } from "@/lib/assets/rules";

/** Equipment bought outright: tracked, with its cost spread over its life. */
export function EquipmentFields({
  track,
  setTrack,
  assetKind,
  setAssetKind,
  life,
  setLife,
  error,
}: {
  track: boolean;
  setTrack: (v: boolean) => void;
  assetKind: AssetKind;
  setAssetKind: (k: AssetKind) => void;
  life: string;
  setLife: (v: string) => void;
  error: (field: string) => string | undefined;
}) {
  return (
    <fieldset className="min-w-0 space-y-3 rounded-xl border border-line p-4">
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-5 accent-[rgb(var(--brand))]"
          checked={track}
          onChange={(e) => setTrack(e.target.checked)}
        />
        <span>
          <span className="block font-semibold text-fg">Track as equipment</span>
          <span className="text-fg-muted">
            It lasts years: its cost is spread over its life instead of counting all this month.
          </span>
        </span>
      </label>
      {track && (
        <div className="grid grid-cols-2 gap-3">
          <Field id="asset.kind" label="What it is" error={error("asset.kind")}>
            {(a11y) => (
              <Select
                {...a11y}
                value={assetKind}
                onChange={(e) => {
                  const k = e.target.value as AssetKind;
                  setAssetKind(k);
                  setLife(String(DEFAULT_LIFE[k]));
                }}
              >
                {ASSET_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {ASSET_KIND_LABELS[k]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field id="asset.usefulLifeMonths" label="Lasts (months)" error={error("asset.usefulLifeMonths")}>
            {(a11y) => (
              <Input
                {...a11y}
                inputMode="numeric"
                className="num"
                value={life}
                onChange={(e) => setLife(e.target.value.replace(/\D/g, ""))}
              />
            )}
          </Field>
        </div>
      )}
    </fieldset>
  );
}
