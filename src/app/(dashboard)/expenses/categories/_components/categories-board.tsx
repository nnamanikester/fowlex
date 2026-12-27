"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Archive, Plus, Tags } from "lucide-react";
import { toast } from "sonner";

import {
  AmountStep,
  AnswerRow,
  Answers,
  ConfirmSentence,
  FlowBar,
  FlowSheet,
  nextAction,
  Question,
  QuestionSheet,
  TextStep,
  useFlow,
} from "@/components/flow";
import { EmptyState, Fab, Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/auth/client";
import { refreshWhenOnline, type Sent, sendOrKeep } from "@/lib/offline/outbox";
import { useAction } from "@/lib/use-action";
import { type CategoryView, SYSTEM_CATEGORIES, validateCategory } from "@/lib/expenses/categories";
import { BudgetBar } from "../../_components/budget-bars";
import { budgetRows } from "@/lib/expenses/budget";
import type { ExpenseView } from "@/lib/expenses/service";
import { formatNaira } from "@/lib/money";

/** The farm's expense categories: their names, monthly budgets, and this month's spend. */
export function CategoriesBoard({
  categories,
  expenses,
  today,
  canManage,
}: {
  categories: CategoryView[];
  expenses: ExpenseView[];
  today: string;
  canManage: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = React.useState<CategoryView | "new" | null>(null);
  const [showArchived, setShowArchived] = React.useState(false);
  const month = today.slice(0, 7);
  // Approved spending only: waiting and rejected spending doesn't count.
  const spent = new Map<string, number>();
  for (const e of expenses)
    if (e.approval === "approved" && e.date.slice(0, 7) === month)
      spent.set(e.category, (spent.get(e.category) ?? 0) + e.amountKobo);
  const budgets = new Map(budgetRows(categories, expenses, month).map((r) => [r.key, r]));
  const shown = categories.filter((c) => showArchived || !c.archived);

  return (
    <div className="space-y-4">
      {canManage && (
        <Button size="sm" className="hidden lg:inline-flex" onClick={() => setEditing("new")}>
          <Plus /> Add category
        </Button>
      )}
      {shown.length ? (
        <Panel flush>
          <ul className="divide-y divide-line">
            {shown.map((c) => (
              <li key={c.key}>
                <button
                  type="button"
                  disabled={!canManage}
                  onClick={() => setEditing(c)}
                  className="focus-ring flex w-full items-center gap-3 px-5 py-3.5 text-left enabled:hover:bg-surface-subtle"
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-fg">{c.name}</span>
                      {c.archived && <Badge>Archived</Badge>}
                      {!c.builtIn && <Badge tone="info">Yours</Badge>}
                    </span>
                    <span className="block text-xs text-fg-muted">
                      {c.monthlyBudgetKobo === null
                        ? "No budget"
                        : `Budget ${formatNaira(c.monthlyBudgetKobo)} a month`}
                    </span>
                  </span>
                  {!budgets.has(c.key) && (
                    <span className="num flex shrink-0 flex-col items-end gap-1.5 text-right">
                      <span className="block font-semibold text-fg">{formatNaira(spent.get(c.key) ?? 0)}</span>
                      <span className="block text-xs text-fg-subtle">this month</span>
                    </span>
                  )}
                </button>
                {budgets.has(c.key) && (
                  <div className="px-5 pb-3.5">
                    <BudgetBar row={budgets.get(c.key)!} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      ) : (
        <Panel>
          <EmptyState icon={<Tags />} title="No categories" description="Add one to sort your spending." />
        </Panel>
      )}
      {categories.some((c) => c.archived) && (
        <button
          type="button"
          className="focus-ring rounded-md text-sm font-medium text-brand-fg"
          onClick={() => setShowArchived((v) => !v)}
        >
          {showArchived ? "Hide archived categories" : "Show archived categories"}
        </button>
      )}
      {canManage && <Fab label="Add category" icon={<Plus />} onClick={() => setEditing("new")} />}
      {editing && (
        <CategorySheet
          key={editing === "new" ? "new" : editing.key}
          category={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(message) => {
            setEditing(null);
            toast.success(message);
            refreshWhenOnline(router);
          }}
        />
      )}
    </div>
  );
}

/**
 * A new category in two questions (docs/flows.md): its name, then a monthly budget (none usually),
 * with the sentence to confirm. One already made reads as its answers, each a question to change,
 * and can be archived (or used again).
 */
function CategorySheet({
  category,
  onClose,
  onSaved,
}: {
  category: CategoryView | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [name, setName] = React.useState(category?.name ?? "");
  const [budget, setBudget] = React.useState<number | null>(category?.monthlyBudgetKobo ?? null);
  const [asking, setAsking] = React.useState<"name" | "budget" | null>(null);
  const [tried, setTried] = React.useState(false);
  const flow = useFlow(ORDER);
  const action = useAction();
  const errors = validateCategory({ name, monthlyBudgetKobo: budget });
  const tidy = name.trim();

  const save = (archived = category?.archived ?? false) => {
    setTried(true);
    if (Object.keys(errors).length) return;
    const body = { name, monthlyBudgetKobo: budget, archived };
    void action.run(
      (): Promise<Sent<unknown>> =>
        category
          ? // A change (its name, budget, archiving) is kept on the phone with no signal and sent once.
            sendOrKeep(`/api/expense-categories/${category.key}`, body, {
              requestId: crypto.randomUUID(),
              label: `${tidy}, changed`,
              method: "PATCH",
            })
          : apiRequest("/api/expense-categories", "POST", body)
              .then((result) => ({ queued: false as const, result }))
              .catch((e) => {
                // A name already used is said on the name's own question.
                if ((e as { field?: string }).field === "name") flow.go("name");
                throw e;
              }),
      {
        onSuccess: (sent) => {
          const said =
            category && archived !== category.archived
              ? archived
                ? `${tidy} archived`
                : `${tidy} is back`
              : category
                ? `${tidy} saved`
                : `${tidy} added`;
          onSaved(sent.queued ? `${said} on this phone. It sends by itself when you're online.` : `${said}.`);
        },
      },
    );
  };
  const problem = (field: "name" | "monthlyBudgetKobo") => action.fieldError(field, tried ? errors[field] : undefined);
  const nameStep = (onDone: () => void) => (
    <TextStep
      id="name"
      label="The category's name"
      value={name}
      maxLength={40}
      placeholder="Security"
      onChange={(v) => {
        action.clear();
        setName(v);
      }}
      onDone={onDone}
      invalid={!!problem("name")}
    />
  );
  const budgetStep = (
    <AmountStep
      id="monthlyBudgetKobo"
      label="A month"
      value={budget}
      onChange={(k) => {
        action.clear();
        setBudget(k);
      }}
      invalid={!!problem("monthlyBudgetKobo")}
    />
  );
  const budgetHint = "Fowlex shows how much of it is spent each month. Leave it empty for no budget.";

  if (category && asking) {
    return (
      <QuestionSheet
        title={asking === "name" ? "Rename the category" : "Change the budget"}
        question={asking === "name" ? "What's the category called?" : `How much a month for ${category.name}?`}
        hint={asking === "name" ? "Past expenses take the new name too." : budgetHint}
        onClose={onClose}
        onBack={() => {
          setName(category.name);
          setBudget(category.monthlyBudgetKobo);
          setAsking(null);
        }}
        busy={action.busy}
        problem={action.failure?.message ?? (tried ? (errors.name ?? errors.monthlyBudgetKobo) : undefined)}
        save={{ label: "Save", onClick: () => save(), loading: action.busy }}
      >
        {asking === "name" ? nameStep(() => save()) : budgetStep}
      </QuestionSheet>
    );
  }

  if (category)
    return (
      <FlowSheet
        title={category.name}
        onClose={() => !action.busy && onClose()}
        step="answers"
        order={["answers"]}
        bar={
          !SYSTEM_CATEGORIES.includes(category.key) && (
            <div className="space-y-2">
              {action.failure && (
                <p role="alert" className="rounded-xl border border-warning-line bg-warning-subtle px-4 py-3 text-fg">
                  {action.failure.message}
                </p>
              )}
              <Button
                changes
                variant="secondary"
                size="lg"
                fullWidth
                loading={action.busy}
                onClick={() => save(!category.archived)}
              >
                <Archive /> {category.archived ? "Use it again" : "Archive this category"}
              </Button>
            </div>
          )
        }
      >
        <div className="space-y-4">
          <Answers>
            <AnswerRow label="Name" value={category.name} onChange={() => setAsking("name")} />
            <AnswerRow
              label="Monthly budget"
              value={category.monthlyBudgetKobo === null ? "" : formatNaira(category.monthlyBudgetKobo)}
              empty="No budget"
              onChange={() => setAsking("budget")}
            />
          </Answers>
          {!category.archived && (
            <p className="text-sm text-fg-muted">
              Archived categories stay on past expenses but can&apos;t be chosen for new ones.
            </p>
          )}
        </div>
      </FlowSheet>
    );

  const next = () => {
    setTried(true);
    if (errors.name) return;
    setTried(false);
    flow.next();
  };
  return (
    <FlowSheet
      title="Add a category"
      onClose={() => !action.busy && onClose()}
      index={flow.index}
      count={ORDER.length}
      step={flow.at}
      order={ORDER}
      bar={
        <FlowBar
          onBack={flow.back}
          busy={action.busy}
          problem={
            action.failure?.message ??
            (tried ? (flow.at === "name" ? errors.name : errors.monthlyBudgetKobo) : undefined)
          }
          primary={
            flow.at === "name"
              ? nextAction(next)
              : { label: `Add ${tidy}`, onClick: () => save(), loading: action.busy, icon: <Plus /> }
          }
        />
      }
    >
      {flow.at === "name" ? (
        <Question
          title="What does the farm spend on?"
          hint="Security, internet, fuel: a name for this kind of spending."
        >
          {nameStep(next)}
        </Question>
      ) : (
        <Question title={`A monthly budget for ${tidy}?`} hint={budgetHint}>
          <div className="space-y-5">
            {budgetStep}
            <ConfirmSentence>
              Add {tidy} as a kind of spending,{" "}
              {budget ? `with a budget of ${formatNaira(budget)} a month.` : "with no budget."}
            </ConfirmSentence>
          </div>
        </Question>
      )}
    </FlowSheet>
  );
}

const ORDER = ["name", "budget"] as const;
