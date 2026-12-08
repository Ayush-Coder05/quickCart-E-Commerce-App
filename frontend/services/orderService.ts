// ─────────────────────────────────────────────────────────────────────────────
//  services/orderService.ts
//
//  Centralised order logic using MongoDB FastAPI API (/api/orders).
// ─────────────────────────────────────────────────────────────────────────────

import AsyncStorage from "@react-native-async-storage/async-storage";
import { api } from "../utils/api";
import { CartItem } from "../utils/cartStore";
import { SavedAddress } from "./addressService";
import { sendLocalOrderNotification } from "./notificationService";

export interface PlaceOrderParams {
  uid:             string;
  userEmail:       string;
  cartItems:       CartItem[];
  selectedAddress: SavedAddress;
  grandTotal:      number;
  itemTotal:       number;
  deliveryFee:     number;
  freeDelivery?:   boolean;
}

export interface PlaceOrderResult {
  orderId:           string;
  estimatedDelivery: Date;
}

const checkoutKey = (uid: string) => "@quickcart_checkout_" + uid;

export async function clearCheckoutAttempt(uid: string) {
  await AsyncStorage.removeItem(checkoutKey(uid));
}

export async function placeOrder(params: PlaceOrderParams): Promise<PlaceOrderResult> {
  const { cartItems, selectedAddress, grandTotal, itemTotal, deliveryFee } = params;
  const items = cartItems.map((item) => ({
    id: item.id,
    title: item.title,
    quantity: item.quantity,
    price: item.price,
    imageUrl: item.imageUrl ?? "",
  })).sort((first, second) => first.id.localeCompare(second.id));
  const signature = JSON.stringify({
    items: items.map(({ id, quantity, price }) => [id, quantity, price]),
    address: selectedAddress.id,
    grandTotal,
  });
  const raw = await AsyncStorage.getItem(checkoutKey(params.uid));
  let previous: { signature?: string; id?: string } | null = null;
  if (raw) {
    try { previous = JSON.parse(raw); } catch { /* An older value can be replaced. */ }
  }
  const requestId = previous?.signature === signature && previous.id
    ? previous.id : Date.now().toString(36) + "-" + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  await AsyncStorage.setItem(checkoutKey(params.uid), JSON.stringify({ signature, id: requestId }));

  const result = await api.post<{ success: boolean; orderId: string; estimatedDelivery: string }>(
    "/api/orders",
    {
      checkoutRequestId: requestId,
      cartItems: items,
      selectedAddress: {
        id: selectedAddress.id,
        label: selectedAddress.label,
        recipientName: selectedAddress.recipientName,
        phone: selectedAddress.phone,
        houseFlat: selectedAddress.houseFlat,
        streetArea: selectedAddress.streetArea,
        landmark: selectedAddress.landmark,
        city: selectedAddress.city,
        state: selectedAddress.state,
        postalCode: selectedAddress.postalCode,
        notes: selectedAddress.notes,
      },
      grandTotal,
      itemTotal,
      deliveryFee,
      freeDelivery: params.freeDelivery ?? (deliveryFee === 0),
      paymentMethod: "Cash on Delivery",
    },
  );
  const estimatedDelivery = new Date(result.estimatedDelivery);
  if (!result.success || !result.orderId || !Number.isFinite(estimatedDelivery.getTime())) {
    throw new Error("QuickCart could not confirm your order. Try again to check its status.");
  }
  sendLocalOrderNotification(
    "Order Placed Successfully!",
    "Your order #" + result.orderId.slice(-6).toUpperCase() + " has been confirmed.",
  ).catch(() => {});
  return { orderId: result.orderId, estimatedDelivery };
}

/**
 * Fetch all orders for current user from MongoDB.
 */
export async function getMyOrders(): Promise<any[]> {
  try {
    const res = await api.get<{ success: boolean; orders: any[] }>("/api/orders");
    return res.orders || [];
  } catch (err) {
    console.warn("[orderService] getMyOrders error:", err);
    return [];
  }
}

/**
 * Notify admin devices via push token if available.
 */
export async function notifyAdmins(
  orderId:   string,
  itemCount: number,
  total:     number,
): Promise<void> {
  try {
    const res = await api.get<{ success: boolean; users: any[] }>("/api/users").catch(() => null);
    if (!res?.users) return;

    const tokens: string[] = res.users
      .filter((u: any) => u.role === "admin" && u.pushToken && u.pushToken.startsWith("ExponentPushToken["))
      .map((u: any) => u.pushToken);

    if (tokens.length === 0) return;

    const messages = tokens.map((to) => ({
      to,
      sound:    "default",
      title:    "🛒 New Order Received!",
      body:     `${itemCount} item${itemCount !== 1 ? "s" : ""} · ₹${total} · #${orderId.slice(-8).toUpperCase()}`,
      data:     { orderId, screen: "admin/orders" },
      priority: "high",
      channelId: "quickcart-orders",
    }));

    const BATCH_SIZE = 100;
    for (let i = 0; i < messages.length; i += BATCH_SIZE) {
      const batch = messages.slice(i, i + BATCH_SIZE);
      await fetch("https://exp.host/--/api/v2/push/send", {
        method:  "POST",
        headers: {
          "Accept":       "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(batch),
      });
    }
  } catch (err) {
    console.warn("[orderService] notifyAdmins failed:", err);
  }
}
