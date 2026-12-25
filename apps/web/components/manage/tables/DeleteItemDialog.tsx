"use client";

import { useState, useTransition } from "react";
import { deleteMapElementAction, deleteTableAction } from "@/app/r/[tenant]/manage/tables/actions";
import { TABLES_COPY as C, tablesErrorText } from "@/lib/copy/manage-tables";
import type { TableHolderRef } from "@/lib/manage/tables-errors";
import { AlertIcon, Button, Modal } from "@/components/ui";
import type { EditorItem } from "./items";

/**
 * Confirm deleting a table or a map element. A table answers `deleted` or `archived` (it has history); a table in use is
 * refused and the dialog names what holds it. An open order gets a link to the table's page in the POS (which leaves
 * Admin and locks it, so it says so and does not prefetch).
 */
export function DeleteItemDialog({
  slug,
  item,
  orderHref,
  onClose,
  onDone,
}: {
  slug: string;
  item: EditorItem;
  /** The POS page of this table, for the "open order" holder. */
  orderHref: string;
  onClose: () => void;
  onDone: (outcome: "deleted" | "archived") => void;
}) {
  const [failure, setFailure] = useState<{ text: string; holder?: TableHolderRef } | null>(null);
  const [pending, start] = useTransition();
  const isTable = item.table !== null;

  function confirm() {
    setFailure(null);
    start(async () => {
      if (item.table) {
        const res = await deleteTableAction(slug, { table_id: item.table.id });
        if (res.ok) onDone(res.data);
        else
          setFailure({
            text: tablesErrorText(res.error, { detail: res.detail, holder: res.holder }),
            holder: res.holder,
          });
      } else {
        const res = await deleteMapElementAction(slug, { element_id: item.ref.id });
        if (res.ok) onDone("deleted");
        else setFailure({ text: tablesErrorText(res.error) });
      }
    });
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={isTable ? C.del.confirmTable(item.title) : C.del.confirmElement(item.title)}
    >
      <div className="space-y-4">
        <p className="text-body text-ink-muted">{isTable ? C.del.tableBody : C.del.elementBody}</p>
        <div role="status" aria-live="polite" className="empty:hidden">
          {failure ? (
            <div className="space-y-2 rounded-field border border-danger bg-danger-soft p-3 text-body font-medium text-danger-ink">
              <p className="flex items-start gap-2">
                <AlertIcon size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
                <span>
                  <span className="font-semibold">{C.errorPrefix}</span> {failure.text}
                </span>
              </p>
              {failure.holder?.kind === "order" ? (
                <p>
                  <a
                    href={orderHref}
                    className="focus-ring inline-flex min-h-11 items-center font-semibold underline"
                  >
                    {C.del.seeOrder}
                  </a>{" "}
                  <span className="text-body-sm">{C.del.seeOrderNote}</span>
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="outline" onClick={onClose}>
            {C.del.cancel}
          </Button>
          <Button variant="danger" loading={pending} onClick={confirm}>
            {C.del.confirm}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
