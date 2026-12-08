import Ionicons from "@expo/vector-icons/Ionicons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Share, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, layout, type } from "../../brand";
import { ProductImage } from "../../components/ProductImage";
import type { FirestoreProduct } from "../../services/firestoreService";
import { useProductPhotos, useStockRevision } from "../../services/productPhotos";
import { api } from "../../utils/api";
import { cartStore } from "../../utils/cartStore";
import { formatRupees } from "../../utils/currency";
import { useSelectedState } from "../../utils/stateStore";

export default function ItemDetailScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { id, product: productParam } = useLocalSearchParams<{ id: string; product?: string }>();
  const selectedState = useSelectedState() ?? "";
  const stockRevision = useStockRevision();
  const photos = useProductPhotos();
  const [snapshot, setSnapshot] = useState<{ id: string; state: string; product: FirestoreProduct | null }>();
  const [cartItems, setCartItems] = useState(cartStore.items);

  const passedProduct = useMemo(() => {
    try {
      const value = JSON.parse(productParam ?? "null") as FirestoreProduct | null;
      return value?.id === id ? value : null;
    } catch {
      return null;
    }
  }, [id, productParam]);

  useEffect(() => {
    return cartStore.subscribe(setCartItems);
  }, []);

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    api.get<{ product: FirestoreProduct & { photoUpdatedAt?: string } }>(
      `/api/products/${encodeURIComponent(id)}?stateName=${encodeURIComponent(selectedState)}`, controller.signal,
    ).then(({ product }) => {
      if (controller.signal.aborted) return;
      setSnapshot({ id, state: selectedState, product: {
        ...product, updatedAt: product.photoUpdatedAt ? new Date(product.photoUpdatedAt).getTime() : undefined,
      } });
    }).catch(() => {
      if (!controller.signal.aborted) setSnapshot((previous) => previous?.id === id && previous.state === selectedState
        ? previous : { id, state: selectedState, product: null });
    });
    return () => controller.abort();
  }, [id, selectedState, stockRevision]);

  const current = snapshot?.id === id && snapshot?.state === selectedState ? snapshot : undefined;
  const product = current?.product ?? passedProduct;
  const handleBack = () => router.canGoBack() ? router.back() : router.replace("/home");
  if (!product) {
    return (
      <View style={[styles.empty, { paddingTop: insets.top }]}>
        {!current && id ? <ActivityIndicator color={colors.primary} /> : <Text style={styles.context}>Product unavailable.</Text>}
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" style={styles.icon} onPress={handleBack}>
          <Ionicons name="arrow-back" size={22} color={colors.primary} />
        </Pressable>
      </View>
    );
  }

  const price = product.price ?? 0;
  const livePhoto = photos.get(product.id);
  const imageUrl = livePhoto?.imageUrl ?? product.imageUrl ?? passedProduct?.imageUrl;
  const cartProduct = { ...product, imageUrl, updatedAt: livePhoto?.updatedAt ?? product.updatedAt };
  const quantity = cartItems.find((item) => item.id === product.id)?.quantity ?? 0;
  const cartCount = cartItems.reduce((count, item) => count + item.quantity, 0);
  const outOfStock = product.availability === "out_of_stock" || product.availableStock === 0;
  const canPurchase = product.availability === "available" && !outOfStock;
  const atLimit = typeof product.availableStock === "number" && quantity >= product.availableStock;
  const share = () => {
    void Share.share({ message: `${product.title} · ${formatRupees(price)} on QuickCart` }).catch(() => undefined);
  };
  const buy = () => {
    if (!canPurchase) return;
    if (quantity === 0) cartStore.add(cartProduct);
    router.push("/cart");
  };
  const widescreen = width >= 760;

  return (
    <View style={styles.screen}>
      <StatusBar style="dark" />
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <View style={styles.headerInner}>
          <Pressable accessibilityRole="button" accessibilityLabel="Go back" style={styles.icon} onPress={handleBack}>
            <Ionicons name="arrow-back" size={22} color={colors.primary} />
          </Pressable>
          <Text style={styles.headerTitle} numberOfLines={1}>{product.categoryName || "Product details"}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Search" style={styles.icon} onPress={() => router.push("/search")}>
            <Ionicons name="search-outline" size={22} color={colors.primary} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={`Cart, ${cartCount} items`} style={styles.icon} onPress={() => router.push("/cart")}>
            <Ionicons name="bag-handle-outline" size={21} color={colors.primary} />
            {cartCount > 0 && <Text style={styles.count}>{cartCount > 9 ? "9+" : cartCount}</Text>}
          </Pressable>
        </View>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <View style={[styles.sheet, widescreen && styles.sheetWide]}>
          <View style={[styles.hero, widescreen && styles.heroWide]}>
            <ProductImage uri={imageUrl} updatedAt={cartProduct.updatedAt} label={product.title} category={product.categoryName} iconSize={52} />
            <Pressable accessibilityRole="button" accessibilityLabel="Share product" style={[styles.icon, styles.share]} onPress={share}>
              <Ionicons name="share-outline" size={21} color={colors.primary} />
            </Pressable>
          </View>
          <View style={styles.detail}>
            <Text style={styles.title} accessibilityRole="header">{product.title}</Text>
            {product.label ? <Text style={styles.context}>{product.label}</Text> : null}
            <Text style={styles.price}>{formatRupees(price)}</Text>
            <Text style={[styles.availability, !canPurchase && styles.unavailable]}>{canPurchase ? "Available to order" : outOfStock ? "Out of stock" : "Unavailable"}</Text>
            {product.city ? (
              <View style={styles.location}>
                <Ionicons name="location-outline" size={18} color={colors.primary} />
                <Text style={[styles.context, styles.locationText]}>Ships from {product.city}</Text>
              </View>
            ) : null}
            {product.description ? (
              <View style={styles.description}>
                <Text style={styles.subtitle}>About this item</Text>
                <Text style={styles.context}>{product.description}</Text>
              </View>
            ) : null}
          </View>
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <View style={styles.footerInner}>
          {quantity > 0 ? (
            <View style={styles.quantity}>
              <Pressable accessibilityRole="button" accessibilityLabel="Remove one" style={styles.icon} onPress={() => cartStore.remove(product.id)}>
                <Ionicons name="remove" size={21} color={colors.primary} />
              </Pressable>
              <Text style={styles.quantityText}>{quantity}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Add one" disabled={!canPurchase || atLimit}
                style={[styles.icon, (!canPurchase || atLimit) && styles.disabled]} onPress={() => cartStore.add(cartProduct)}>
                <Ionicons name="add" size={21} color={colors.primary} />
              </Pressable>
            </View>
          ) : (
            <Pressable accessibilityRole="button" disabled={!canPurchase} style={[styles.outline, !canPurchase && styles.disabled]} onPress={() => cartStore.add(cartProduct)}>
              <Text style={styles.outlineText}>Add to cart</Text>
            </Pressable>
          )}
          <Pressable accessibilityRole="button" disabled={!canPurchase && quantity === 0}
            style={[styles.primary, !canPurchase && quantity === 0 && styles.disabled]} onPress={quantity > 0 ? () => router.push("/cart") : buy}>
            <Text style={styles.primaryText}>{quantity > 0 ? "View cart" : "Buy now"}</Text>
            <Ionicons name="arrow-forward" size={18} color={colors.surface} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  empty: { flex: 1, gap: 16, justifyContent: "center", alignItems: "center", backgroundColor: colors.canvas },
  header: { backgroundColor: colors.canvas, borderBottomWidth: 1, borderColor: colors.border, paddingHorizontal: 16, paddingBottom: 8 },
  headerInner: { width: "100%", maxWidth: layout.storefrontWidth, alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 8 },
  headerTitle: { flex: 1, color: colors.ink, fontSize: 14, fontWeight: "700" },
  icon: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: colors.primaryTint },
  count: { position: "absolute", top: 2, right: 1, backgroundColor: colors.accent, color: colors.ink, fontWeight: "800", fontSize: 10, borderRadius: 6, overflow: "hidden", paddingHorizontal: 3 },
  scroll: { flex: 1 },
  content: { padding: 16, paddingBottom: 28 },
  sheet: { width: "100%", maxWidth: layout.storefrontWidth, alignSelf: "center", gap: 18 },
  sheetWide: { flexDirection: "row", alignItems: "flex-start", gap: 26 },
  hero: { height: 264, borderRadius: layout.radius, overflow: "hidden", backgroundColor: colors.primaryTint },
  heroWide: { flex: 1, height: 430 },
  share: { position: "absolute", right: 10, bottom: 10, backgroundColor: colors.surface },
  detail: { flex: 1, backgroundColor: colors.surface, borderRadius: layout.radius, padding: 20, borderWidth: 1, borderColor: colors.border },
  title: { fontFamily: type.display, fontSize: 32, lineHeight: 38, color: colors.ink },
  context: { color: colors.muted, fontSize: 14, lineHeight: 21, marginTop: 5 },
  price: { color: colors.ink, fontSize: 24, fontWeight: "800", marginTop: 20 },
  availability: { alignSelf: "flex-start", marginTop: 10, color: colors.primary, fontSize: 13, fontWeight: "700", backgroundColor: colors.primarySoft, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 6, overflow: "hidden" },
  unavailable: { backgroundColor: colors.canvas, color: colors.danger },
  location: { marginTop: 18, flexDirection: "row", alignItems: "center", gap: 8 },
  locationText: { marginTop: 0, flexShrink: 1 },
  description: { marginTop: 18, paddingTop: 16, borderTopWidth: 1, borderColor: colors.border },
  subtitle: { fontFamily: type.display, color: colors.ink, fontSize: 21 },
  footer: { paddingTop: 10, paddingHorizontal: 16, backgroundColor: colors.surface, borderTopWidth: 1, borderColor: colors.border },
  footerInner: { width: "100%", maxWidth: layout.formWidth, alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 10 },
  outline: { flex: 1, minHeight: 48, alignItems: "center", justifyContent: "center", backgroundColor: colors.primaryTint, borderRadius: 12, paddingHorizontal: 7 },
  outlineText: { color: colors.primary, fontSize: 14, fontWeight: "800", textAlign: "center" },
  primary: { flex: 1, minHeight: 48, paddingHorizontal: 10, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 8, backgroundColor: colors.primary, borderRadius: 12 },
  primaryText: { color: colors.surface, fontSize: 14, fontWeight: "800", flexShrink: 1 },
  quantity: { flexDirection: "row", alignItems: "center", gap: 6 },
  quantityText: { color: colors.ink, textAlign: "center", minWidth: 20, fontWeight: "800" },
  disabled: { opacity: 0.5 },
});
