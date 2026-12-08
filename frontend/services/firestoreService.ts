// services/firestoreService.ts
//
// Catalog and content service powered by MongoDB FastAPI backend (/api/...)

import { api } from "../utils/api";
import { getProductPhotos, normalizeProductImageUrl, subscribeToProductPhotos, subscribeToStock } from "./productPhotos";
export { normalizeProductImageUrl } from "./productPhotos";

export interface FirestoreBanner {
  id: string;
  title: string;
  subtitle?: string;
  order: number;
}

export interface FirestoreCategory {
  id: string;
  name: string;
  icon: string;
  color: string;
  order: number;
  isActive?: boolean;
  hasPage?: boolean;
  isVisible?: boolean;
}

export interface FirestoreProduct {
  id: string;
  stateName: string;
  stateId: string;
  city: string;
  categoryId: string;
  categoryName: string;
  title: string;
  description: string;
  tags: string[];
  rating: number;
  price?: number;
  label?: string;
  availability: "available" | "out_of_stock" | "unavailable";
  availableStock?: number;
  imageUrl?: string;
  emoji?: string;
  updatedAt?: number;
}

const CATALOG_REQUEST_TIMEOUT_MS = 8_000;
const PRODUCT_REFRESH_INTERVAL_MS = 10_000;

const CATEGORY_COLORS = [
  "#22C55E",
  "#F97316",
  "#3B82F6",
  "#A855F7",
  "#EF4444",
  "#14B8A6",
  "#F59E0B",
  "#6366F1",
];

const CATEGORY_ICONS: Record<string, string> = {
  fruits: "Fruit",
  vegetables: "Veg",
  dairy: "Milk",
  bakery: "Bread",
  snacks: "Snack",
  beverages: "Drink",
  grocery: "Cart",
  household: "Home",
  personal: "Care",
};

function normalizeId(value: string | null | undefined): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function normalizeAvailability(value: unknown): FirestoreProduct["availability"] {
  const raw = String(value ?? "available").toLowerCase();
  if (raw === "unavailable") return "unavailable";
  if (raw.includes("out") || raw.includes("sold") || raw === "false") {
    return "out_of_stock";
  }
  return "available";
}

function localBanner(stateName: string) {
  return {
    title: `The local shelf in ${stateName}`,
    subtitle: "Find groceries and everyday staples for your area.",
  };
}

const legacyBannerCopy: Record<string, { title: string; subtitle: string }> = {
  b_10min_global: {
    title: "Make room for the everyday",
    subtitle: "Browse groceries and home essentials in your delivery area.",
  },
  b_festive_global: {
    title: "Start with the pantry",
    subtitle: "Find grains, cooking oils and snacks for your next shop.",
  },
  b_fresh_global: {
    title: "Plan around the produce",
    subtitle: "Browse fruit and vegetables available near you.",
  },
};

async function getCatalog<T>(url: string): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CATALOG_REQUEST_TIMEOUT_MS);
  try {
    return await api.get<T>(url, controller.signal);
  } finally {
    clearTimeout(timeout);
  }
}

export async function getStateBanners(stateName: string): Promise<FirestoreBanner[]> {
  try {
    const queryParam = stateName ? `?stateName=${encodeURIComponent(stateName)}` : "";
    const res = await getCatalog<{ banners: any[] }>(`/api/banners${queryParam}`);
    if (res?.banners && res.banners.length > 0) {
      return res.banners.map((b) => {
        const id = String(b.id || b._id);
        const copy = legacyBannerCopy[id] ?? (id.startsWith("b_state_") ? localBanner(stateName) : undefined);
        return { id, title: copy?.title ?? b.title ?? "", subtitle: copy?.subtitle ?? b.subtitle, order: b.order ?? 0 };
      });
    }
  } catch (err) {
    console.warn("[firestoreService] MongoDB banners fetch error:", err);
  }
  return [{ id: "default-local", ...localBanner(stateName), order: 0 }];
}

export async function getStateCategories(): Promise<FirestoreCategory[]> {
  try {
    const res = await getCatalog<{ categories: any[] }>("/api/categories");
    if (res?.categories && res.categories.length > 0) {
      return res.categories.map((c: any, index: number) => ({
        id: c.id || c._id,
        name: c.name || "",
        icon: c.icon || CATEGORY_ICONS[normalizeId(c.name)] || "Cart",
        color: c.color || CATEGORY_COLORS[index % CATEGORY_COLORS.length] || "#F97316",
        order: c.order ?? index + 1,
        isActive: c.isActive !== false,
        hasPage: c.hasPage !== false,
        isVisible: c.isVisible !== false,
      }));
    }
  } catch (err) {
    console.warn("[firestoreService] MongoDB categories fetch error:", err);
  }
  return [];
}

async function getStateProducts(stateName: string): Promise<FirestoreProduct[]> {
  const queryParam = stateName ? `?stateName=${encodeURIComponent(stateName)}&limit=200` : "?limit=200";
  const res = await getCatalog<{ products: any[] }>(`/api/products${queryParam}`);
  if (!Array.isArray(res?.products)) {
    throw new Error("Invalid product catalog response");
  }
  return res.products.map((p) => ({
    id: p.id || p._id,
    stateName: p.stateName || stateName,
    stateId: p.stateId || normalizeId(p.stateName || stateName),
    city: p.city || "",
    categoryId: p.categoryId || "general",
    categoryName: p.categoryName || "General",
    title: p.title || p.name || "",
    description: p.description || "",
    tags: Array.isArray(p.tags) ? p.tags : [],
    rating: Number(p.rating ?? 4.5),
    price: Number(p.price ?? 0),
    label: p.label,
    availability: normalizeAvailability(p.availability),
    availableStock: p.availableStock,
    imageUrl: p.photoUpdatedAt ? normalizeProductImageUrl(p.imageUrl) : normalizeProductImageUrl(p.imageUrl) || undefined,
    emoji: p.emoji || "Bag",
    updatedAt: p.photoUpdatedAt || p.updatedAt ? new Date(p.photoUpdatedAt ?? p.updatedAt).getTime() : undefined,
  }));
}

function subscribeToProductData<T>(load: () => Promise<T>, onData: (data: T) => void, onError: () => void) {
  let active = true;
  let loading = false;
  let queued = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const sync = async () => {
    if (!active) return;
    if (loading) {
      queued = true;
      return;
    }
    clearTimeout(timer);
    timer = undefined;
    loading = true;
    try {
      const data = await load();
      if (active) onData(data);
    } catch {
      if (active) onError();
    } finally {
      loading = false;
      if (active) {
        if (queued) {
          queued = false;
          void sync();
        } else {
          timer = setTimeout(sync, PRODUCT_REFRESH_INTERVAL_MS);
        }
      }
    }
  };

  void sync();

  return {
    retry: () => void sync(),
    unsubscribe: () => {
      active = false;
      clearTimeout(timer);
    },
  };
}

export function subscribeToStateProducts(
  stateName: string,
  onProducts: (products: FirestoreProduct[]) => void,
  onError: () => void,
) {
  let base: FirestoreProduct[] | undefined;
  const publish = () => {
    if (!base) return;
    const photos = getProductPhotos();
    onProducts(base.map((product) => {
      const photo = photos.get(product.id);
      return photo ? { ...product, ...photo } : product;
    }));
  };

  const stopWatching = subscribeToProductPhotos(publish);
  const catalogue = subscribeToProductData(() => getStateProducts(stateName), (products) => {
    base = products;
    publish();
  }, onError);
  const stopWatchingStock = subscribeToStock(catalogue.retry);

  return {
    retry: catalogue.retry,
    unsubscribe: () => {
      catalogue.unsubscribe();
      stopWatching();
      stopWatchingStock();
    },
  };
}

export function subscribeToAdminProducts(states: string[], callback: (products: FirestoreProduct[]) => void): () => void {
  let isMounted = true;

  const sync = async () => {
    try {
      const res = await api.get<{ success: boolean; products: any[] }>("/api/products?limit=500");
      if (isMounted && res?.products && Array.isArray(res.products)) {
        const mapped: FirestoreProduct[] = res.products.map((p: any) => ({
          id: p.id || p._id,
          stateName: p.stateName || p.state || "",
          stateId: p.stateId || normalizeId(p.stateName || p.state || ""),
          city: p.city || p.serviceCity || "",
          categoryId: p.categoryId || "general",
          categoryName: p.categoryName || "General",
          title: p.title || p.name || "",
          description: p.description || "",
          tags: Array.isArray(p.tags) ? p.tags : [],
          rating: Number(p.rating ?? 4.5),
          price: Number(p.price ?? 0),
          label: p.label,
          availability: normalizeAvailability(p.availability),
          availableStock: p.availableStock,
          imageUrl: p.photoUpdatedAt ? normalizeProductImageUrl(p.imageUrl) : normalizeProductImageUrl(p.imageUrl) || undefined,
          emoji: p.emoji || "Bag",
          updatedAt: p.photoUpdatedAt || p.updatedAt ? new Date(p.photoUpdatedAt ?? p.updatedAt).getTime() : undefined,
          source: "root",
          stock: p.stock ?? 0,
        } as any));
        callback(mapped);
      }
    } catch (err) {
      console.warn("[subscribeToAdminProducts] fetch error:", err);
    }
  };

  sync();
  const timer = setInterval(sync, 10000);

  return () => {
    isMounted = false;
    clearInterval(timer);
  };
}
