import { colors, layout, type } from "../brand";
import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView, Pressable, StatusBar, Alert } from "react-native";
import { router } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ProductImage } from "../components/ProductImage";
import { useProductPhotos } from "../services/productPhotos";
import { cartStore, CartItem } from "../utils/cartStore";
import { formatRupees } from "../utils/currency";
import { ROUTES } from "../utils/routes";
import { useSelectedState } from "../utils/stateStore";
import { useOrderStock } from "../utils/useOrderStock";

const PRIMARY_COLOR = colors.primary;
const BG_COLOR = colors.canvas;
const TEXT_DARK = colors.ink;
const TEXT_MUTED = colors.muted;
const DELIVERY_FEE = 30;
const FREE_DELIVERY_THRESHOLD = 200;

function CartItemRow({ item, stockLimit }: { item: CartItem; stockLimit?: number }) {
  const photo = useProductPhotos().get(item.id);
  const imageUrl = photo?.imageUrl ?? item.imageUrl;
  const itemSubtotal = item.price * item.quantity;

  const limit = stockLimit ?? item.availableStock;
  const handleIncrease = () => cartStore.increaseQty(item.id, limit);
  const handleDecrease = () => cartStore.remove(item.id); // decrements or removes at qty 1

  const handleDelete = () => {
    Alert.alert(
      "Remove item",
      `Remove "${item.title}" from your cart?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () => cartStore.deleteItem(item.id),
        },
      ]
    );
  };

  return (
    <View style={styles.cartItem}>
      {/* Emoji / image */}
      <View style={styles.itemPhoto}>
        <ProductImage uri={imageUrl} updatedAt={photo?.updatedAt ?? item.updatedAt} label={item.title} iconSize={22} />
      </View>

      {/* Info */}
      <View style={styles.itemInfo}>
        <Text style={styles.itemTitle} numberOfLines={2}>{item.title}</Text>
        {item.label ? <Text style={styles.itemLabel}>{item.label}</Text> : null}
        <Text style={styles.itemPrice}>{formatRupees(item.price)} each</Text>
        <Text style={styles.itemSubtotal}>{formatRupees(itemSubtotal)}</Text>
        {limit !== undefined && item.quantity > limit && (
          <Text style={styles.stockMessage}>{limit === 0 ? "Out of stock in your state" : `Only ${limit} available in your state`}</Text>
        )}
      </View>

      {/* Controls */}
      <View style={styles.controlsColumn}>
        {/* Trash button */}
        <Pressable style={styles.trashBtn} onPress={handleDelete} hitSlop={8}>
          <Ionicons name="trash-outline" size={16} color={colors.danger} />
        </Pressable>

        {/* Qty stepper */}
        <View style={styles.qtyControl}>
          <Pressable style={styles.qtyBtn} onPress={handleDecrease}>
            <Text style={styles.qtyBtnText}>{item.quantity === 1 ? "🗑" : "−"}</Text>
          </Pressable>
          <Text style={styles.qtyValue}>{item.quantity}</Text>
          <Pressable
            style={styles.qtyBtn}
            disabled={limit !== undefined && item.quantity >= limit}
            onPress={handleIncrease}
          >
            <Text style={styles.qtyBtnText}>+</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

export default function CartScreen() {
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState<CartItem[]>(cartStore.items);
  const stock = useOrderStock(items, useSelectedState());

  useEffect(() => {
    // Sync on mount
    setItems([...cartStore.items]);
    return cartStore.subscribe((newItems) => setItems(newItems));
  }, []);

  const itemTotal   = cartStore.totalPrice;
  const deliveryFee = itemTotal >= FREE_DELIVERY_THRESHOLD || itemTotal === 0 ? 0 : DELIVERY_FEE;
  const grandTotal  = itemTotal + deliveryFee;
  const isCartEmpty = items.length === 0;

  const handleClearCart = () => {
    Alert.alert(
      "Clear cart",
      "Remove all items from your cart?",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Clear", style: "destructive", onPress: () => cartStore.clear() },
      ]
    );
  };

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="dark-content" />

      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={24} color={TEXT_DARK} />
        </Pressable>
        <Text style={styles.headerTitle}>Your Cart</Text>
        {!isCartEmpty ? (
          <Pressable onPress={handleClearCart} style={styles.clearBtn}>
            <Text style={styles.clearBtnText}>Clear</Text>
          </Pressable>
        ) : (
          <View style={{ width: 48 }} />
        )}
      </View>

      <View style={styles.promoBanner}>
        <Text style={styles.promoBannerText}>🚚 Free Delivery on Orders Above ₹200</Text>
      </View>

      {isCartEmpty ? (
        /* ── Empty state ──────────────────────────────────────────────────── */
        <View style={styles.emptyState}>
          <View style={styles.emptyEmoji}>
            <Ionicons name="cart-outline" size={72} color={colors.border} />
          </View>
          <Text style={styles.emptyTitle}>Your cart is empty</Text>
          <Text style={styles.emptySub}>Looks like you haven&apos;t added anything yet.</Text>
          <Pressable style={styles.shopBtn} onPress={() => router.back()}>
            <Text style={styles.shopBtnText}>Start Shopping</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 120 }]}
          >
            {/* Items */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>
                Items ({cartStore.totalItems} {cartStore.totalItems === 1 ? "item" : "items"})
              </Text>
              <View style={styles.card}>
                {items.map((item, index) => (
                  <View key={item.id}>
                    <CartItemRow item={item} stockLimit={stock?.[item.id]} />
                    {index < items.length - 1 && <View style={styles.divider} />}
                  </View>
                ))}
              </View>
            </View>

            {/* Bill Details */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Bill Details</Text>
              <View style={styles.card}>
                <View style={styles.billRow}>
                  <Text style={styles.billLabel}>Subtotal</Text>
                  <Text style={styles.billValue}>{formatRupees(itemTotal)}</Text>
                </View>

                <View style={styles.billRow}>
                  <Text style={styles.billLabel}>Delivery Charge</Text>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <Text style={[styles.billValue, deliveryFee === 0 ? styles.freeText : null]}>
                      {deliveryFee === 0 ? "FREE" : formatRupees(deliveryFee)}
                    </Text>
                  </View>
                </View>

                {itemTotal > 0 && itemTotal < FREE_DELIVERY_THRESHOLD ? (
                  <Text style={styles.deliveryHint}>
                    Add {formatRupees(FREE_DELIVERY_THRESHOLD - itemTotal)} more to get FREE delivery.
                  </Text>
                ) : itemTotal >= FREE_DELIVERY_THRESHOLD ? (
                  <Text style={[styles.deliveryHint, { backgroundColor: colors.primarySoft, color: colors.primaryDark }]}>
                    🎉 You have unlocked FREE delivery!
                  </Text>
                ) : null}

                <View style={[styles.divider, { marginVertical: 12 }]} />

                <View style={styles.billRow}>
                  <Text style={styles.grandTotalLabel}>Total</Text>
                  <Text style={styles.grandTotalValue}>{formatRupees(grandTotal)}</Text>
                </View>
              </View>
            </View>
          </ScrollView>

          {/* ── Checkout Bar (only shown when cart has items) ─────────────── */}
          <View style={[styles.checkoutBarContainer, { bottom: 0, paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={styles.checkoutBarInner}>
              <View>
                <Text style={styles.checkoutTotalLabel}>To Pay</Text>
                <Text style={styles.checkoutTotalValue}>{formatRupees(grandTotal)}</Text>
              </View>
              <Pressable
                style={styles.checkoutBtn}
                onPress={() => router.push(ROUTES.checkout)}
              >
                <Text style={styles.checkoutBtnText}>Checkout</Text>
                <Ionicons name="chevron-forward" size={18} color="#fff" />
              </Pressable>
            </View>
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: BG_COLOR },
  header: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    backgroundColor: "#fff",
    paddingBottom: 16, paddingHorizontal: 16,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  backBtn:  { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  clearBtn: { paddingHorizontal: 8, paddingVertical: 4 },
  clearBtnText: { color: colors.danger, fontSize: 13, fontWeight: "700" },
  headerTitle: { color: TEXT_DARK, fontSize: 23, fontFamily: type.display },
  promoBanner: { backgroundColor: colors.primaryTint, paddingVertical: 8, paddingHorizontal: 16, alignItems: "center", borderBottomWidth: 1, borderBottomColor: colors.primarySoft },
  promoBannerText: { color: colors.primaryDark, fontSize: 13, fontWeight: "700" },

  scroll:        { flex: 1 },
  scrollContent: { padding: 16, width: "100%", maxWidth: layout.formWidth, alignSelf: "center" },

  section:      { marginBottom: 24 },
  sectionTitle: { color: TEXT_DARK, fontSize: 16, fontWeight: "800", marginBottom: 12, paddingHorizontal: 4 },
  card:         { backgroundColor: "#fff", borderRadius: 16, padding: 16, borderWidth: 1, borderColor: colors.border },
  divider:      { height: 1, backgroundColor: colors.border, marginVertical: 16 },

  cartItem:           { flexDirection: "row", alignItems: "center", gap: 8 },
  itemPhoto: { width: 52, height: 52, backgroundColor: colors.primaryTint, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  itemInfo:           { flex: 1 },
  itemTitle:          { color: TEXT_DARK, fontSize: 13, fontWeight: "600", marginBottom: 2, lineHeight: 18 },
  itemLabel:          { color: TEXT_MUTED, fontSize: 11, marginBottom: 2 },
  itemPrice:          { color: TEXT_MUTED, fontSize: 12, fontWeight: "500" },
  itemSubtotal:       { color: TEXT_DARK, fontSize: 14, fontWeight: "800", marginTop: 2 },
  stockMessage:       { color: colors.danger, fontSize: 12, marginTop: 2 },

  controlsColumn: { alignItems: "center", gap: 8, minWidth: 70 },
  trashBtn:       { padding: 4 },

  qtyControl:  { flexDirection: "row", alignItems: "center", backgroundColor: PRIMARY_COLOR, borderRadius: 6, overflow: "hidden" },
  qtyBtn:      { minWidth: 32, minHeight: 44, alignItems: "center", justifyContent: "center" },
  qtyBtnText:  { color: "#fff", fontSize: 14, fontWeight: "900" },
  qtyValue:    { color: "#fff", fontSize: 13, fontWeight: "800", minWidth: 20, textAlign: "center" },

  billRow:         { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
  billLabel:       { color: TEXT_MUTED, fontSize: 14, fontWeight: "500" },
  billValue:       { color: TEXT_DARK, fontSize: 14, fontWeight: "700" },
  freeText:        { color: PRIMARY_COLOR, fontWeight: "900" },
  deliveryHint:    { color: PRIMARY_COLOR, fontSize: 12, fontWeight: "600", backgroundColor: colors.primarySoft, padding: 8, borderRadius: 6, overflow: "hidden", marginBottom: 8 },
  grandTotalLabel: { color: TEXT_DARK, fontSize: 16, fontWeight: "800" },
  grandTotalValue: { color: TEXT_DARK, fontSize: 18, fontWeight: "900" },

  emptyState: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  emptyEmoji: { marginBottom: 16 },
  emptyTitle: { color: TEXT_DARK, fontSize: 20, fontWeight: "800", marginBottom: 8 },
  emptySub:   { color: TEXT_MUTED, fontSize: 15, textAlign: "center", marginBottom: 24 },
  shopBtn:    { backgroundColor: PRIMARY_COLOR, paddingHorizontal: 24, paddingVertical: 12, borderRadius: 8 },
  shopBtnText: { color: "#fff", fontSize: 15, fontWeight: "800" },

  checkoutBarContainer: { position: "absolute", left: 0, right: 0, padding: 12, backgroundColor: "#fff", borderTopLeftRadius: 16, borderTopRightRadius: 16, shadowColor: "#000", shadowOffset: { width: 0, height: -4 }, shadowOpacity: 0.08, shadowRadius: 12, elevation: 15 },
  checkoutBarInner:     { width: "100%", maxWidth: layout.formWidth, alignSelf: "center", flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: PRIMARY_COLOR, borderRadius: 12, paddingHorizontal: 20, paddingVertical: 14 },
  checkoutTotalLabel:   { color: "rgba(255,255,255,0.9)", fontSize: 12, fontWeight: "600", marginBottom: 2 },
  checkoutTotalValue:   { color: "#fff", fontSize: 18, fontWeight: "900" },
  checkoutBtn:          { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "rgba(255,255,255,0.2)", paddingHorizontal: 16, paddingVertical: 10, borderRadius: 8 },
  checkoutBtnText:      { color: "#fff", fontSize: 15, fontWeight: "800" },
});


