"use client";

import * as React from "react";

import { TransferAccount } from "@/components/payments/transfer-account";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { apiRequest } from "@/lib/auth/client";
import type { CollectionView } from "@/lib/collections/service";
import { naira } from "@/lib/flows/words";
import type { QuickSale } from "@/lib/sales/quick";

import type { SellNowState } from "./use-sell-now";

/** After a sale paid by transfer: the account to pay into, until the money lands. */
export function TransferPay({ s, collection, sold }: { s: SellNowState; collection: CollectionView; sold: QuickSale }) {
  const { setCollection, action, simulated, onDone } = s;
  const leave = () => onDone(`${sold.invoice.number} is waiting for the transfer: it's marked paid when it lands.`);
  return (
    <Sheet
      key="pay"
      open
      onClose={leave}
      title="Pay by transfer"
      subtitle="Show them this screen, or send them the details"
      footer={
        <Button variant="ghost" fullWidth onClick={leave}>
          Done for now: it turns paid by itself
        </Button>
      }
    >
      <TransferAccount
        collection={collection}
        checkUrl={(id) => `/api/collections/${id}`}
        simulated={simulated}
        showCharges
        onPaid={(c) => onDone(`Paid by transfer: ${naira(c.invoiceKobo)} for ${c.invoiceNumber}.`)}
        onNew={() =>
          void action.run(() => apiRequest<CollectionView>(`/api/invoices/${sold.invoice.id}/collect`, "POST"), {
            toastError: true,
            onSuccess: setCollection,
          })
        }
      />
    </Sheet>
  );
}
