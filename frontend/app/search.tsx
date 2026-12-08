import { colors, layout, type } from "../brand";
import Ionicons from "@expo/vector-icons/Ionicons";
import { ProductImage } from "../components/ProductImage";
import { router } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MainTabs, MAIN_TABS_HEIGHT } from "../components/MainTabs";
import { FirestoreProduct, subscribeToStateProducts } from "../services/firestoreService";
import { cartStore } from "../utils/cartStore";
import { formatRupees } from "../utils/currency";
import { stateStore } from "../utils/stateStore";

const PRIMARY = colors.primary;
const BG = colors.canvas;
const TEXT = colors.ink;
const MUTED = colors.muted;

export default function SearchScreen() {
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState("");
  const [catalog, setCatalog] = useState<{ stateName: string; products: FirestoreProduct[] | null } | null>(null);
  const [selectedState, setSelectedState] = useState(stateStore.current);
  const currentCatalog = catalog?.stateName === selectedState ? catalog : null;
  const loading = Boolean(selectedState && !currentCatalog);

  useEffect(() => stateStore.subscribe(setSelectedState), []);

  useEffect(() => {
    if (!selectedState) return;
    const { unsubscribe } = subscribeToStateProducts(
      selectedState,
      (products) => setCatalog({ stateName: selectedState, products }),
      () => setCatalog((previous) => previous?.stateName === selectedState
        ? previous
        : { stateName: selectedState, products: null }),
    );
    return unsubscribe;
  }, [selectedState]);

  const filtered = useMemo(() => {
    const products = currentCatalog?.products ?? [];
    const needle = query.trim().toLowerCase();
    if (!needle) return products;
    return products.filter((item) =>
      `${item.title} ${item.label ?? ""} ${item.categoryName ?? ""} ${item.categoryId ?? ""}`.toLowerCase().includes(needle),
    );
  }, [currentCatalog, query]);

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.header}>
        <Text style={styles.title}>Search</Text>
        <Text style={styles.subtitle}>Find products available in your selected state.</Text>
      </View>

      <View style={styles.searchBox}>
        <Ionicons name="search" size={20} color={MUTED} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search milk, bread, snacks..."
          placeholderTextColor={MUTED}
          style={styles.input}
          returnKeyType="search"
        />
        {query ? (
          <Pressable onPress={() => setQuery("")} hitSlop={10}>
            <Ionicons name="close-circle" size={20} color={MUTED} />
          </Pressable>
        ) : null}
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={PRIMARY} />
          <Text style={styles.emptyText}>Loading products...</Text>
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ padding: 16, paddingBottom: MAIN_TABS_HEIGHT + insets.bottom + 24 }}
          ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
          ListEmptyComponent={
            <View style={styles.center}>
              <Ionicons name="search-outline" size={44} color={colors.border} />
              <Text style={styles.emptyTitle}>
                {currentCatalog?.products === null ? "Couldn’t load products" : "No products found"}
              </Text>
              <Text style={styles.emptyText}>Try a different name or change your state.</Text>
            </View>
          }
          renderItem={({ item }) => (
            <Pressable
              style={styles.card}
              onPress={() => router.push({ pathname: "/product/[id]", params: { id: item.id, product: JSON.stringify(item) } })}
            >
              <View style={styles.thumb}>
                <ProductImage uri={item.imageUrl} updatedAt={item.updatedAt} category={item.categoryName} label={item.title} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.name} numberOfLines={2}>{item.title}</Text>
                <Text style={styles.meta}>{item.label || item.categoryName}</Text>
                <Text style={styles.price}>{formatRupees(item.price ?? 0)}</Text>
              </View>
              <Pressable
                style={[styles.addBtn, (item.availability !== "available" || item.availableStock === 0) && { opacity: 0.6 }]}
                disabled={item.availability !== "available" || item.availableStock === 0}
                onPress={() => cartStore.add(item)}
              >
                <Text style={styles.addText}>{item.availability === "out_of_stock" ? "Out of Stock" : (
                  item.availability === "available" && item.availableStock !== 0 ? "ADD" : "Unavailable"
                )}</Text>
              </Pressable>
            </Pressable>
          )}
        />
      )}

      <MainTabs active="search" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: BG },
  header: { backgroundColor: "#FFFFFF", paddingHorizontal: 16, paddingTop: 14, paddingBottom: 12 },
  title: { color: TEXT, fontSize: 31, fontFamily: type.display },
  subtitle: { color: MUTED, fontSize: 13, marginTop: 3, fontWeight: "500" },
  searchBox: {
    margin: 16, width: "92%", maxWidth: layout.formWidth, alignSelf: "center",
    height: 50,
    borderRadius: 14,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    gap: 10,
  },
  input: { flex: 1, color: TEXT, fontSize: 15, fontWeight: "600" },
  center: { alignItems: "center", justifyContent: "center", padding: 28, gap: 8 },
  emptyTitle: { color: TEXT, fontSize: 16, fontWeight: "800" },
  emptyText: { color: MUTED, fontSize: 13, textAlign: "center" },
  card: {
    width: "100%", maxWidth: layout.formWidth, alignSelf: "center",
    minHeight: 92,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
  },
  thumb: { width: 64, height: 64, borderRadius: 12, backgroundColor: colors.canvas, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  name: { color: TEXT, fontSize: 14, fontWeight: "800" },
  meta: { color: MUTED, fontSize: 12, marginTop: 3 },
  price: { color: PRIMARY, fontSize: 15, fontWeight: "900", marginTop: 5 },
  addBtn: { borderWidth: 1, borderColor: PRIMARY, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7 },
  addText: { color: PRIMARY, fontSize: 12, fontWeight: "900" },
});





