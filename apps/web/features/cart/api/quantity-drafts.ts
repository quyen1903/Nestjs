import type { Cart, CartItem } from "@/types/domain";

/** A quantity shown on screen that has not been sent to the API yet. */
export type QuantityDraft = {
  item: CartItem;
  quantity: number;
  /** Quantity before the first unsent change, restored if the request fails. */
  savedQuantity: number;
  timer?: number;
};

/** Kept outside React so a change survives leaving the cart page. */
const drafts = new Map<string, QuantityDraft>();

export function saveDraft(item: CartItem, quantity: number): QuantityDraft {
  const draft = drafts.get(item.id) ?? { item, quantity, savedQuantity: item.quantity };
  draft.quantity = quantity;
  drafts.set(item.id, draft);
  return draft;
}

/** Removes the draft so it is sent only once. Returns false if it was already taken or discarded. */
export function takeDraft(draft: QuantityDraft): boolean {
  if (drafts.get(draft.item.id) !== draft) return false;
  window.clearTimeout(draft.timer);
  return drafts.delete(draft.item.id);
}

export function listDrafts(): QuantityDraft[] {
  return Array.from(drafts.values());
}

export function discardDrafts(items: CartItem[]) {
  items.forEach((item) => {
    const draft = drafts.get(item.id);
    if (draft) takeDraft(draft);
  });
}

/** Keeps unsent quantities on screen when the cart is reloaded in the meantime. */
export function applyDrafts(items: Cart["items"]): Cart["items"] {
  return items.map((item) => {
    const draft = drafts.get(item.id);
    return draft ? { ...item, quantity: draft.quantity } : item;
  });
}
