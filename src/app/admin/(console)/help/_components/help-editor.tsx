"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ImagePlus, Trash2 } from "lucide-react";

import { Field, FormAlert } from "@/components/auth";
import { GuideBody } from "@/components/help/markdown";
import { useCrumb } from "../../../_components/crumb";
import { ConfirmDialog, Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import { asProblem, type AuthError, authRequest } from "@/lib/auth/client";
import { ROLE_LABELS } from "@/lib/auth/permissions";
import {
  HELP_CATEGORIES,
  HELP_CATEGORY_KEYS,
  HELP_ROLES,
  HELP_SCREEN_KEYS,
  HELP_SCREENS,
  type HelpCategory,
  type HelpRole,
  type HelpScreen,
} from "@/lib/help/catalog";
import type { ArticleRow } from "@/lib/help/admin";
import { imagesOf } from "@/lib/help/markdown";
import { cn } from "@/lib/utils";

type Draft = {
  title: string;
  slug: string;
  summary: string;
  category: HelpCategory;
  body: string;
  keywords: string;
  pages: HelpScreen[];
  roles: HelpRole[];
  popular: boolean;
};

const EMPTY: Draft = {
  title: "",
  slug: "",
  summary: "",
  category: "getting-started",
  body: "",
  keywords: "",
  pages: [],
  roles: [],
  popular: false,
};

const draftOf = (a: ArticleRow): Draft => ({
  title: a.title,
  slug: a.slug,
  summary: a.summary,
  category: a.category,
  body: a.body,
  keywords: a.keywords.join(", "),
  pages: a.pages,
  roles: a.roles,
  popular: !!a.popular,
});

const payload = (d: Draft) => ({
  ...d,
  keywords: d.keywords
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean),
});

/**
 * Writing one guide (help.edit): its title and address, one line, topic, who it's for, the
 * screens whose "How this works" opens it, search words, and the Markdown with a live preview of
 * exactly what the app shows. Pictures upload into the text where the cursor is. Saving keeps a
 * published guide published (the app shows the change at once); Publish and Make draft are their
 * own step, audited. Only a draft can be deleted.
 */
export function HelpEditor({ id }: { id: string }) {
  const isNew = id === "new";
  const router = useRouter();
  const [article, setArticle] = React.useState<ArticleRow | null>(null);
  const [draft, setDraft] = React.useState<Draft | null>(isNew ? EMPTY : null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [problem, setProblem] = React.useState<{ message: string; field?: string } | null>(null);
  const [busy, setBusy] = React.useState<"save" | "status" | "image" | null>(null);
  const [saved, setSaved] = React.useState<string | null>(null);
  const [view, setView] = React.useState<"write" | "preview">("write");
  const [deleting, setDeleting] = React.useState(false);
  const body = React.useRef<HTMLTextAreaElement>(null);
  const picker = React.useRef<HTMLInputElement>(null);
  useCrumb(isNew ? "New guide" : article?.title);

  React.useEffect(() => {
    if (isNew) return;
    let live = true;
    authRequest<{ article: ArticleRow }>(`/api/help/${id}`, "GET")
      .then((r) => {
        if (!live) return;
        setArticle(r.article);
        setDraft(draftOf(r.article));
      })
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [id, isNew]);

  if (failure) return <FormAlert title={failure.message} />;
  if (!draft) return <p className="text-sm text-fg-muted">Loading the guide…</p>;

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((d) => ({ ...d!, [key]: value }));
    setSaved(null);
  };
  const toggle = <T extends string>(list: T[], value: T) =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
  const error = (field: string) => (problem?.field === field ? problem.message : null);
  const changed = !article || JSON.stringify(payload(draftOf(article))) !== JSON.stringify(payload(draft));

  const save = async (): Promise<ArticleRow | null> => {
    setBusy("save");
    setProblem(null);
    try {
      const { article: next } = isNew
        ? await authRequest<{ article: ArticleRow }>("/api/help", "POST", payload(draft))
        : await authRequest<{ article: ArticleRow }>(`/api/help/${id}`, "PATCH", payload(draft));
      setArticle(next);
      setDraft(draftOf(next));
      setSaved(next.status === "published" ? "Saved. It shows in the app now." : "Saved as a draft.");
      if (isNew) router.replace(`/help/${next.id}`);
      return next;
    } catch (e) {
      setProblem(asProblem(e));
      return null;
    } finally {
      setBusy(null);
    }
  };

  const setStatus = async (status: "published" | "draft") => {
    const current = changed ? await save() : article;
    if (!current) return;
    setBusy("status");
    setProblem(null);
    try {
      const { article: next } = await authRequest<{ article: ArticleRow }>(`/api/help/${current.id}/status`, "POST", {
        status,
      });
      setArticle(next);
      setSaved(
        status === "published" ? "Published. It shows in the app now." : "Made a draft. It's gone from the app.",
      );
    } catch (e) {
      setProblem(asProblem(e));
    } finally {
      setBusy(null);
    }
  };

  const addPicture = async (file: File) => {
    setBusy("image");
    setProblem(null);
    const form = new FormData();
    form.set("file", file);
    try {
      const response = await fetch("/api/help/images", { method: "POST", body: form });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(json?.error?.message ?? "The picture didn't upload. Try again.");
      const box = body.current;
      const at = box?.selectionStart ?? draft.body.length;
      const line = `\n\n![Describe what the picture shows](${json.url})\n\n`;
      set("body", `${draft.body.slice(0, at).trimEnd()}${line}${draft.body.slice(at).trimStart()}`.trim());
    } catch (e) {
      setProblem({ message: (e as Error).message, field: "body" });
    } finally {
      setBusy(null);
    }
  };

  const published = article?.status === "published";
  const missingAlt = imagesOf(draft.body).filter((i) => !i.alt || i.alt.startsWith("Describe")).length;

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Link
          href="/help"
          className="focus-ring inline-flex items-center gap-1 rounded-md text-sm font-semibold text-brand-fg"
        >
          <ChevronLeft className="size-4" aria-hidden />
          Help
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <h1 className="truncate text-2xl font-extrabold tracking-tight text-fg-heading">
              {isNew ? "New guide" : draft.title || "Untitled guide"}
            </h1>
            {article && (
              <Badge tone={published ? "success" : "neutral"} dot>
                {published ? "Published" : "Draft"}
              </Badge>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {saved && (
              <p role="status" className="text-sm text-success-fg">
                {saved}
              </p>
            )}
            {article && !published && (
              <Button type="button" variant="ghost" size="sm" onClick={() => setDeleting(true)}>
                <Trash2 className="size-4" aria-hidden />
                Delete
              </Button>
            )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={busy === "save"}
              disabled={!changed && !isNew}
              onClick={() => void save()}
            >
              {isNew ? "Save draft" : "Save"}
            </Button>
            {!isNew && (
              <Button
                type="button"
                size="sm"
                variant={published ? "secondary" : "primary"}
                loading={busy === "status"}
                onClick={() => void setStatus(published ? "draft" : "published")}
              >
                {published ? "Make draft" : "Publish"}
              </Button>
            )}
          </div>
        </div>
      </div>

      {problem && !problem.field && <FormAlert title={problem.message} />}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-6">
          <Panel label="The guide">
            <div className="space-y-4">
              <Field
                id="help-title"
                label="Title"
                hint="A plain task: “Book a new batch of chicks”."
                error={error("title")}
              >
                {(a11y) => <Input {...a11y} value={draft.title} onChange={(e) => set("title", e.target.value)} />}
              </Field>
              <Field
                id="help-summary"
                label="One line"
                hint="What it helps with, under the title and in search."
                error={error("summary")}
              >
                {(a11y) => <Input {...a11y} value={draft.summary} onChange={(e) => set("summary", e.target.value)} />}
              </Field>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Segmented
                  label="Write or preview"
                  size="sm"
                  value={view}
                  onChange={setView}
                  options={[
                    { value: "write", label: "Write" },
                    { value: "preview", label: "Preview" },
                  ]}
                  className="lg:hidden"
                />
                <span className="hidden text-sm font-semibold text-fg lg:block">Steps</span>
                <input
                  ref={picker}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  aria-label="Picture to add"
                  tabIndex={-1}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) void addPicture(file);
                  }}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  loading={busy === "image"}
                  onClick={() => picker.current?.click()}
                >
                  <ImagePlus className="size-4" aria-hidden />
                  Add a picture
                </Button>
              </div>
              <div className="grid gap-4 lg:grid-cols-2">
                <div className={cn(view === "preview" && "max-lg:hidden")}>
                  <Field
                    id="help-body"
                    label="Markdown"
                    hint="Numbered steps (1.), bullets (-), **bold** for buttons, [links](/inventory), and one tip as “> **Tip:** …”."
                    error={error("body")}
                  >
                    {(a11y) => (
                      <Textarea
                        {...a11y}
                        ref={body}
                        rows={22}
                        value={draft.body}
                        onChange={(e) => set("body", e.target.value)}
                        className="font-mono text-[13px] leading-6"
                      />
                    )}
                  </Field>
                </div>
                <section
                  aria-label="Preview"
                  className={cn(
                    "min-h-48 rounded-xl border border-line bg-canvas p-4 sm:p-5",
                    view === "write" && "max-lg:hidden",
                  )}
                >
                  <p className="mb-3 text-xs font-bold uppercase tracking-[0.12em] text-fg-subtle">Preview</p>
                  <h2 className="text-xl font-extrabold tracking-tight text-fg-heading">{draft.title || "Title"}</h2>
                  {draft.summary && <p className="mt-1 text-fg-muted">{draft.summary}</p>}
                  <GuideBody source={draft.body} className="mt-4" />
                </section>
              </div>
              {missingAlt > 0 && (
                <p className="text-sm text-warning-fg">
                  {missingAlt === 1 ? "A picture needs" : `${missingAlt} pictures need`} words saying what it shows, for
                  people who can&apos;t see it.
                </p>
              )}
            </div>
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel label="Where it shows" title="Where it shows">
            <div className="space-y-4">
              <Field id="help-category" label="Topic" error={error("category")}>
                {(a11y) => (
                  <Select
                    {...a11y}
                    value={draft.category}
                    onChange={(e) => set("category", e.target.value as HelpCategory)}
                  >
                    {HELP_CATEGORY_KEYS.map((key) => (
                      <option key={key} value={key}>
                        {HELP_CATEGORIES[key].label}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field
                id="help-slug"
                label="Address"
                hint={`/help/${draft.slug || "made-from-the-title"}`}
                error={error("slug")}
              >
                {(a11y) => <Input {...a11y} value={draft.slug} onChange={(e) => set("slug", e.target.value)} />}
              </Field>
              <div className="flex items-center justify-between gap-4">
                <span className="text-sm font-semibold text-fg">On the help home’s Popular</span>
                <ToggleSwitch checked={draft.popular} onChange={(v) => set("popular", v)} ariaLabel="Popular" />
              </div>
            </div>
          </Panel>

          <Panel label="Who it's for" title="Who it's for" description="Everyone, unless you pick roles.">
            <fieldset className="grid grid-cols-2 gap-2" aria-label="Roles">
              {HELP_ROLES.map((role) => (
                <Check
                  key={role}
                  label={ROLE_LABELS[role]}
                  checked={draft.roles.includes(role)}
                  onChange={() => set("roles", toggle(draft.roles, role))}
                />
              ))}
            </fieldset>
            {error("roles") && <p className="mt-2 text-sm text-danger-fg">{error("roles")}</p>}
          </Panel>

          <Panel
            label="Screens it explains"
            title="Screens it explains"
            description="Their “How this works” link opens this guide."
          >
            <fieldset className="max-h-72 space-y-1 overflow-y-auto" aria-label="Screens">
              {HELP_SCREEN_KEYS.map((screen) => (
                <Check
                  key={screen}
                  label={HELP_SCREENS[screen]}
                  hint={screen.startsWith("sheet:") ? undefined : screen}
                  checked={draft.pages.includes(screen)}
                  onChange={() => set("pages", toggle(draft.pages, screen))}
                />
              ))}
            </fieldset>
            {error("pages") && <p className="mt-2 text-sm text-danger-fg">{error("pages")}</p>}
          </Panel>

          <Panel label="Search words" title="Search words" description="Farmers’ own words for it: bags, drugs, cash.">
            <Field id="help-keywords" label="Words, with commas between" error={error("keywords")}>
              {(a11y) => (
                <Textarea {...a11y} rows={3} value={draft.keywords} onChange={(e) => set("keywords", e.target.value)} />
              )}
            </Field>
          </Panel>
        </div>
      </div>

      {article && (
        <ConfirmDialog
          open={deleting}
          onOpenChange={setDeleting}
          title="Delete this draft?"
          description={`“${article.title}” is deleted for good. It was never shown in the app.`}
          confirmLabel="Delete draft"
          onConfirm={async () => {
            await authRequest(`/api/help/${article.id}`, "DELETE");
            router.push("/help");
          }}
        />
      )}
    </div>
  );
}

function Check({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <label className="flex min-h-9 cursor-pointer items-center gap-2.5 rounded-lg px-2 text-sm text-fg hover:bg-surface-subtle">
      <input type="checkbox" checked={checked} onChange={onChange} className="size-4 accent-[rgb(var(--brand))]" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {hint && <span className="font-mono text-xs text-fg-subtle">{hint}</span>}
    </label>
  );
}
