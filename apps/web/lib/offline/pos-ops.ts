import {
  addLine,
  editLine,
  getOrderDetailAction,
  openOrder,
  removeLine,
  sendOrder,
} from "@/app/r/[tenant]/pos/actions";
import type { OfflineOps } from "./types";

/**
 * The Server Actions of the current bundle, by the names a queue item stores (spec 007 AC 34). A queued item keeps
 * `"addLine"`, never an action id: ids change between deployments, and this object is rebuilt from whatever the page
 * that replays was built with. Only these five are ever queued.
 */
export const posOps: OfflineOps = {
  openOrder,
  addLine,
  editLine,
  removeLine,
  sendOrder,
  async orderOfTable(slug, tableId) {
    const res = await getOrderDetailAction(slug, tableId);
    if (!res.ok) return { ok: false, error: { code: res.error.code, message: res.error.message } };
    const { order, lines } = res.data ?? { order: null, lines: [] };
    if (!order || order.status !== "open") return { ok: true, data: null };
    return {
      ok: true,
      data: {
        orderId: order.id,
        version: order.version,
        drafts: lines.filter((l) => l.status === "draft").length,
      },
    };
  },
};
