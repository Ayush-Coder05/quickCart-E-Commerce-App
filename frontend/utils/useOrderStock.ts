import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import { useStockRevision } from "../services/productPhotos";
import { api } from "./api";
import type { CartItem } from "./cartStore";

export function useOrderStock(items: CartItem[], stateName: string | null, addressId?: string) {
  const revision = useStockRevision();
  const ids = items.map((item) => `productId=${encodeURIComponent(item.id)}`).join("&");
  const location = addressId ? `addressId=${encodeURIComponent(addressId)}` : `stateName=${encodeURIComponent(stateName ?? "")}`;
  const query = ids && (stateName || addressId) ? `${ids}&${location}` : "";
  const [snapshot, setSnapshot] = useState<{ query: string; limits: Record<string, number> }>();

  useFocusEffect(useCallback(() => {
    if (!query) return;
    const request = new AbortController();
    api.get<{ limits: Record<string, number> }>(`/api/orders/stock?${query}`, request.signal)
      .then(({ limits }) => {
        if (!request.signal.aborted) setSnapshot({ query, limits });
      }).catch(() => {});
    return () => request.abort();
  }, [query, revision]));

  return snapshot?.query === query ? snapshot.limits : undefined;
}
