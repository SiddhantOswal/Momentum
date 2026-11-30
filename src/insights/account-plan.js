// What a planned lot contributes to its owner's plan index: the figures stored on the draft
// job sheet, and the delivery date from the order review, which Firestore deletes after a day.

const noDueDate = (dueDateSource) => ({ dueDate: null, dueDateSource });

/** The reviewed order's delivery date. A review that cannot be used never stops planning. */
export async function orderDueDate({ reviewId, reviewFingerprint, ownerSessionId, servicePorts, signal }) {
  if (!reviewId) return noDueDate("no_review");
  let loaded;
  try {
    loaded = await servicePorts?.loadPurchaseOrderReview?.({ reviewId, ownerSessionId, signal });
  } catch (error) {
    if (error?.name === "AbortError" || signal?.aborted) throw error;
  }
  if (!loaded?.ok || loaded.review?.reviewFingerprint !== reviewFingerprint) return noDueDate("review_unavailable");
  const deliveryDate = loaded.review.result.purchaseOrderDocument?.deliveryDate;
  if (!deliveryDate) return noDueDate("not_on_order");
  // Orders carry DD-MM-YYYY.
  return { dueDate: deliveryDate.split("-").reverse().join("-"), dueDateSource: "order_review" };
}

const settings = ({ levers, risk }) => ({
  levers,
  risk: {
    scrapPct: risk.totalScrapPct ?? null,
    scrapKg: risk.totalScrapKg,
    scrapCost: risk.scrapCost,
    currency: risk.currency,
    primaryDefect: risk.primaryDefect,
  },
});

/** The index entry fields taken from a job sheet; the lot store adds the revision's own. */
export function accountPlanFields(jobSheet, due) {
  const { order, baseline, recommended, changes, savings } = jobSheet;
  return {
    orderId: order.orderId,
    itemCode: order.itemCode,
    quantity: order.quantity,
    inkColors: order.inkColors,
    ...due,
    baseline: settings(baseline),
    recommended: settings(recommended),
    changes: changes.map(({ lever, from, to }) => ({ lever, from, to })),
    // A fresh sheet names the saving `inr`; one reloaded from storage on a retry names it `amount`.
    savings: { kg: savings.kg, amount: savings.amount ?? savings.inr, currency: baseline.risk.currency },
  };
}
