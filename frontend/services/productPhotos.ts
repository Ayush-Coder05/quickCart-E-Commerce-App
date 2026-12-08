import type { ImagePickerAsset } from "expo-image-picker";
import { useSyncExternalStore } from "react";
import { AppState, Platform } from "react-native";
import { API_BASE_URL, api, apiRequest } from "../utils/api";

export interface ProductPhoto {
  imageUrl: string;
  updatedAt: number;
}

type SavedPhoto = ProductPhoto & { id: string };
const PHOTO_REFRESH_MS = 3_000;
const PHOTO_TIMEOUT_MS = 8_000;
let photos: ReadonlyMap<string, ProductPhoto> = new Map();
const listeners = new Set<() => void>();
const stockListeners = new Set<() => void>();
let stockRevision = 0;
let stopWatching: (() => void) | undefined;

function applyPhotos(updates: Iterable<readonly [string, ProductPhoto]>) {
  const next = new Map(photos);
  let changed = false;
  for (const [id, value] of updates) {
    const photo = { imageUrl: normalizeProductImageUrl(value.imageUrl), updatedAt: value.updatedAt };
    const previous = next.get(id);
    if (previous && (previous.updatedAt > photo.updatedAt ||
        (previous.updatedAt === photo.updatedAt && previous.imageUrl === photo.imageUrl))) continue;
    next.set(id, photo);
    changed = true;
  }
  if (changed) {
    photos = next;
    listeners.forEach((listener) => listener());
  }
}

function watchPhotos() {
  let active = true;
  let nextRefresh: ReturnType<typeof setTimeout> | undefined;
  let pending: AbortController | undefined;
  let revision: string | undefined;
  const refresh = async () => {
    if (!active || pending) return;
    clearTimeout(nextRefresh);
    const request = new AbortController();
    pending = request;
    const timeout = setTimeout(() => request.abort(), PHOTO_TIMEOUT_MS);
    let refreshDelay = PHOTO_REFRESH_MS;
    try {
      const query = revision ? `?since=${encodeURIComponent(revision)}&stockRevision=${stockRevision}` : "";
      const result = await api.get<{ photos: SavedPhoto[]; revision?: string; stockRevision?: number }>(
        `/api/products/photos${query}`, request.signal,
      );
      if (active && Array.isArray(result.photos)) {
        applyPhotos(result.photos.map((photo) => [photo.id, photo] as const));
        if (typeof result.stockRevision === "number" && result.stockRevision !== stockRevision) {
          stockRevision = result.stockRevision;
          stockListeners.forEach((listener) => listener());
        }
        revision = result.revision;
        if (revision) refreshDelay = 0;
      }
    } catch {
      // Keep the last saved image during a network interruption.
    } finally {
      clearTimeout(timeout);
      pending = undefined;
      if (active && AppState.currentState !== "background") {
        nextRefresh = setTimeout(refresh, refreshDelay);
      }
    }
  };
  const appState = AppState.addEventListener("change", (state) => {
    if (state === "active") {
      revision = undefined;
      void refresh();
    }
    if (state === "background") {
      clearTimeout(nextRefresh);
      pending?.abort();
    }
  });
  void refresh();
  return () => {
    active = false;
    clearTimeout(nextRefresh);
    pending?.abort();
    appState.remove();
  };
}

export function subscribeToProductPhotos(listener: () => void) {
  listeners.add(listener);
  if (!stopWatching) stopWatching = watchPhotos();
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      stopWatching?.();
      stopWatching = undefined;
    }
  };
}

export function subscribeToStock(listener: () => void) {
  stockListeners.add(listener);
  const unsubscribe = subscribeToProductPhotos(() => {});
  return () => {
    stockListeners.delete(listener);
    unsubscribe();
  };
}

const getStockRevision = () => stockRevision;
export const useStockRevision = () => useSyncExternalStore(subscribeToStock, getStockRevision, getStockRevision);

export const getProductPhotos = () => photos;
export const useProductPhotos = () =>
  useSyncExternalStore(subscribeToProductPhotos, getProductPhotos, getProductPhotos);

export function normalizeProductImageUrl(rawUrl?: string): string {
  if (!rawUrl) return "";
  const trimmed = String(rawUrl).trim();
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  if (trimmed.startsWith("/uploads/") || trimmed.startsWith("/api/products/")) {
    return `${API_BASE_URL}${trimmed}`;
  }
  if (trimmed.includes(":5000/uploads/")) {
    return `${API_BASE_URL}${trimmed.substring(trimmed.indexOf("/uploads/"))}`;
  }
  return trimmed;
}

export function productImageSource(imageUrl: string, updatedAt?: string | number) {
  const uri = normalizeProductImageUrl(imageUrl);
  return { uri, cacheKey: `${uri}|${updatedAt ?? ""}` };
}

async function makePhotoForm(draft: string | ImagePickerAsset) {
  const body = new FormData();
  if (typeof draft === "string") {
    body.append("imageUrl", draft.trim());
  } else if (Platform.OS === "web") {
    const file = draft.file ?? await (await fetch(draft.uri)).blob();
    body.append("file", file, draft.fileName ?? "product-photo");
  } else if (draft.base64) {
    body.append("imageBase64", draft.base64);
  } else {
    body.append("file", {
      uri: draft.uri,
      name: draft.fileName ?? "product-photo.jpg",
      type: draft.mimeType ?? "image/jpeg",
    } as unknown as Blob);
  }
  return body;
}

export async function updateProductPhoto(productId: string, draft: string | ImagePickerAsset) {
  const body = await makePhotoForm(draft);
  const { photo, photos: updated, message } = await apiRequest<{
    photo: SavedPhoto; photos?: SavedPhoto[]; message?: string;
  }>(
    `/api/products/${encodeURIComponent(productId)}/photo`, { method: "PUT", body },
  );
  applyPhotos((updated ?? [photo]).map((value) => [value.id, value] as const));
  return message;
}

export async function createProductWithPhoto(product: Record<string, unknown>, draft: string | ImagePickerAsset) {
  const body = await makePhotoForm(draft);
  body.append("product", JSON.stringify(product));
  const { photo } = await apiRequest<{ photo: SavedPhoto }>("/api/products/with-photo", { method: "POST", body });
  applyPhotos([[photo.id, photo]]);
}
