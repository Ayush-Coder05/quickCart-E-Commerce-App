import { colors, layout, type } from "../brand";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState, memo, type ComponentRef } from "react";
import {
  ActivityIndicator,
  useWindowDimensions,
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
  ToastAndroid,
  Modal,
  type GestureResponderEvent,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  FirestoreBanner,
  FirestoreCategory,
  FirestoreProduct,
  getStateBanners,
  getStateCategories,
  subscribeToStateProducts,
} from "../services/firestoreService";
import { stateStore } from "../utils/stateStore";
import { ROUTES } from "../utils/routes";
import { formatRupees } from "../utils/currency";
import { cartStore } from "../utils/cartStore";
import { ProductImage, categoryGlyph } from "../components/ProductImage";
import { Wordmark } from "../components/Wordmark";
import { logoutUser } from "../utils/auth";
import { getAuthToken, getStoredUser } from "../utils/api";
import { MainTabs, MAIN_TABS_HEIGHT } from "../components/MainTabs";

const CART_BAR_HEIGHT = 72;
const GRID_GAP = 12;
const PRIMARY_COLOR = colors.primary;
const BG_COLOR = colors.canvas;
const TEXT_DARK = colors.ink;
const TEXT_MUTED = colors.muted;

interface CatalogContent {
  banners: FirestoreBanner[];
  categories: FirestoreCategory[];
  products: FirestoreProduct[] | null;
  loadFailed: boolean;
}

const EMPTY_CATALOG: CatalogContent = {
  banners: [],
  categories: [],
  products: null,
  loadFailed: false,
};

function BannerSlide({ item, width, index }: { item: FirestoreBanner; width: number; index: number }) {
  const pale = index % 2 === 1;
  const ink = pale ? colors.ink : colors.canvas;

  return (
    <View style={[styles.bannerSlide, { width, backgroundColor: pale ? colors.primarySoft : colors.primaryDark }]}>
      <View style={styles.bannerContent}>
        <Text style={[styles.bannerTitle, { color: ink }]}>{item.title}</Text>
        {item.subtitle ? <Text style={[styles.bannerSub, { color: pale ? colors.muted : colors.primarySoft }]}>{item.subtitle}</Text> : null}
      </View>
      {width >= 300 ? (
        <View style={styles.bannerArtwork} accessible={false}>
          <View style={styles.bannerOutline} />
          <View style={[styles.bannerOutline, styles.bannerOutlineOffset]} />
          <View style={styles.bannerTile}>
            <Ionicons name={pale ? "leaf-outline" : "basket-outline"} size={29} color={colors.primaryDark} />
          </View>
        </View>
      ) : null}
    </View>
  );
}

const CategoryChip = memo(function CategoryChip({ item, selected, onSelectCat }: {
  item: Pick<FirestoreCategory, "id" | "name" | "icon">;
  selected: boolean;
  onSelectCat: (id: string) => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={() => onSelectCat(item.id)}
      style={[styles.categoryItem, selected && styles.categorySelected]}
    >
      {item.id === "all" ? (
        <Ionicons name="grid-outline" size={18} color={PRIMARY_COLOR} />
      ) : (
        /^\p{Extended_Pictographic}/u.test(item.icon)
          ? <Text style={styles.categoryEmoji} accessible={false}>{item.icon}</Text>
          : <ProductImage uri={item.icon} fallbackIcon={categoryGlyph(item.name)} iconSize={18} style={styles.categoryIcon} />
      )}
      <Text style={[styles.categoryLabel, selected && styles.categoryLabelSelected]} numberOfLines={2}>{item.name}</Text>
    </Pressable>
  );
});

function AddToCartControl({ count, onAdd, onRemove }: { count: number; onAdd: () => void; onRemove: () => void }) {
  const pressAdd = (event: GestureResponderEvent) => {
    event.stopPropagation();
    onAdd();
    if (Platform.OS === "android") ToastAndroid.show("Added to cart", ToastAndroid.SHORT);
  };
  const pressRemove = (event: GestureResponderEvent) => {
    event.stopPropagation();
    onRemove();
  };

  if (count === 0) {
    return (
      <Pressable accessibilityRole="button" style={styles.addBtn} onPress={pressAdd}>
        <Text style={styles.addBtnText}>Add</Text>
      </Pressable>
    );
  }

  return (
    <View style={styles.qtyControl}>
      <Pressable accessibilityRole="button" accessibilityLabel="Remove one" style={styles.qtyBtn} onPress={pressRemove}>
        <Text style={styles.qtyBtnText}>-</Text>
      </Pressable>
      <Text style={styles.qtyValue}>{count}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Add one" style={styles.qtyBtn} onPress={pressAdd}>
        <Text style={styles.qtyBtnText}>+</Text>
      </Pressable>
    </View>
  );
}

const ProductCard = memo(function ProductCard({ item, width, cartCount, onAdd, onRemove }: {
  item: FirestoreProduct; width: number; cartCount: number; onAdd: () => void; onRemove: () => void;
}) {
  const isOutOfStock = item.availability === "out_of_stock" || item.availableStock === 0;
  const canPurchase = item.availability === "available" && item.availableStock !== 0;

  return (
    <View style={[styles.card, { width }]}>
      <Pressable style={{ flex: 1 }} onPress={() => router.push({ pathname: "/product/[id]", params: { id: item.id, product: JSON.stringify(item) } })}>
        <View style={styles.cardImage}>
          <ProductImage uri={item.imageUrl} updatedAt={item.updatedAt} category={item.categoryName} label={item.title} iconSize={34} />
        </View>
        
        <Text style={styles.cardName} numberOfLines={2}>{item.title}</Text>
        
        <View style={styles.cardMetaRow}>
          {item.label ? <Text style={styles.cardUnit}>{item.label}</Text> : null}
          {item.city ? (
            <View style={styles.cityBadge}>
              <Ionicons name="location" size={10} color={TEXT_MUTED} />
              <Text style={styles.cityText} numberOfLines={1}>{item.city}</Text>
            </View>
          ) : null}
        </View>
        
      </Pressable>

      <View style={styles.cardBottom}>
        <Text style={styles.cardPrice}>{formatRupees(item.price ?? 0)}</Text>
        {canPurchase ? (
          <AddToCartControl count={cartCount} onAdd={onAdd} onRemove={onRemove} />
        ) : (
          <View style={styles.disabledAddBtn}>
            <Text style={styles.disabledAddBtnText}>{isOutOfStock ? "Sold out" : "Unavailable"}</Text>
          </View>
        )}
      </View>
    </View>
  );
});

function CartDot({ count }: { count: number }) {
  if (count === 0) return null;

  return (
    <View pointerEvents="none" style={styles.cartDot}>
      <Text style={styles.cartDotText}>{count > 9 ? "9+" : count}</Text>
    </View>
  );
}

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const listWidth = Math.min(width, layout.storefrontWidth) - 32;
  const columns = listWidth >= 900 ? 4 : listWidth >= 620 ? 3 : 2;
  const cardWidth = (listWidth - GRID_GAP * (columns - 1)) / columns;
  const [currentState, setCurrentState] = useState(stateStore.current);
  const [stateHydrated, setStateHydrated] = useState(stateStore.isHydrated);

  const [isAccountModalVisible, setIsAccountModalVisible] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);

  const [catalog, setCatalog] = useState<(CatalogContent & { stateName: string }) | null>(null);
  const { banners, categories, products, loadFailed } =
    catalog?.stateName === currentState ? catalog : EMPTY_CATALOG;
  const retryProducts = useRef<(() => void) | null>(null);
  const bannerScroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [bannerPage, setBannerPage] = useState(0);

  const [selectedCat, setSelectedCat] = useState("all");
  const [search, setSearch]           = useState("");
  
  const [totalItems, setTotalItems] = useState(cartStore.totalItems);
  const [quantityMap, setQuantityMap] = useState<Record<string, number>>(
    () => Object.fromEntries(cartStore.items.map((i) => [i.id, i.quantity]))
  );

  useEffect(() => {
    const syncState = (nextState: string | null) => {
      setCurrentState(nextState);
      setStateHydrated(stateStore.isHydrated);
      setBannerPage(0);
    };
    syncState(stateStore.current);
    return stateStore.subscribe(syncState);
  }, []);

  useEffect(() => {
    // Sync on mount (in case hydration already loaded items)
    const sync = (items: import('../utils/cartStore').CartItem[]) => {
      setTotalItems(items.reduce((s, i) => s + i.quantity, 0));
      setQuantityMap(Object.fromEntries(items.map((i) => [i.id, i.quantity])));
    };
    // Immediately sync current state
    sync(cartStore.items);
    return cartStore.subscribe(sync);
  }, []);
  

  useFocusEffect(
    useCallback(() => {
      if (!stateHydrated) return;

      let active = true;
      if (!currentState) {
        void getAuthToken().catch(() => null).then((token) => {
          if (active) router.replace(token ? ROUTES.permissionFlow : ROUTES.login);
        });
        return () => { active = false; };
      }

      setCatalog((previous) => previous?.stateName === currentState
        ? { ...previous, loadFailed: false }
        : { ...EMPTY_CATALOG, stateName: currentState });

      const updateCatalog = (update: Partial<CatalogContent>) => {
        if (!active) return;
        setCatalog((previous) => previous?.stateName === currentState ? { ...previous, ...update } : previous);
      };

      const { retry, unsubscribe } = subscribeToStateProducts(
        currentState,
        (liveProducts) => {
          updateCatalog({ products: liveProducts, loadFailed: false });
          if (liveProducts.length > 0) void cartStore.syncWithProducts(liveProducts);
        },
        () => updateCatalog({ loadFailed: true }),
      );
      retryProducts.current = retry;
      void getStateBanners(currentState).then((items) => {
        updateCatalog({ banners: items.filter((item) => item.id !== "b1" && !item.title.includes("Local Services")) });
      });
      void getStateCategories().then((items) => updateCatalog({ categories: items }));

      return () => {
        active = false;
        retryProducts.current = null;
        unsubscribe();
      };
    }, [currentState, stateHydrated]),
  );

  // Memoized: only valid categories
  const validCategories = useMemo(() => {
    return categories.filter(c => c.isActive !== false && c.isVisible !== false);
  }, [categories]);

  // Memoized: only recomputes when products/selectedCat/search actually change
  const filtered = useMemo(() => {
    return (products ?? []).filter((p) => {
      // 1. Search text filter
      const q = search.trim().toLowerCase();
      if (q) {
        const titleMatch = p.title?.toLowerCase().includes(q);
        const catMatch = p.categoryName?.toLowerCase().includes(q);
        const tagMatch = p.tags?.some((t) => t.toLowerCase().includes(q));
        const descMatch = p.description?.toLowerCase().includes(q);
        if (!titleMatch && !catMatch && !tagMatch && !descMatch) {
          return false;
        }
      }

      // 2. Category filter
      if (selectedCat === "all" || !selectedCat) {
        return true;
      }
      
      // Strict match based on categoryId or categoryName
      return (
        p.categoryId === selectedCat ||
        p.categoryName?.toLowerCase() === selectedCat.toLowerCase()
      );
    });
  }, [products, selectedCat, search]);

  const addToCart = useCallback((product: FirestoreProduct) => {
    cartStore.add(product);
  }, []);

  const removeFromCart = useCallback((id: string) => {
    cartStore.remove(id);
  }, []);

  const onSelectCat = useCallback((id: string) => setSelectedCat(id), []);

  const keyExtractor = useCallback((item: FirestoreProduct) => item.id, []);

  const renderProduct = useCallback(({ item }: { item: FirestoreProduct }) => (
    <ProductCard
      item={item}
      width={cardWidth}
      cartCount={quantityMap[item.id] ?? 0}
      onAdd={() => addToCart(item)}
      onRemove={() => removeFromCart(item.id)}
    />
  ), [cardWidth, quantityMap, addToCart, removeFromCart]);

  const handleLogout = async () => {
    setIsAccountModalVisible(false);
    await logoutUser();
    await stateStore.clear();
    router.replace(ROUTES.login);
  };

  const handleAccountPress = async () => {
    let userIsAdmin = false;
    const storedUser = await getStoredUser();
    if (storedUser?.role === "admin") {
      userIsAdmin = true;
    }

    setIsAdmin(userIsAdmin);
    setIsAccountModalVisible(true);
  };
  const handleChangeState = () => {
    router.push(ROUTES.statePicker);
  };
  const handleRetry = () => {
    setCatalog((previous) => previous?.stateName === currentState ? { ...previous, loadFailed: false } : previous);
    retryProducts.current?.();
  };

  const ListHeader = useMemo(() => (
    <>
      {/* Banner carousel */}
      {search.length === 0 && selectedCat === "all" && banners.length > 0 ? (
        <View style={styles.bannerSection}>
          <View style={styles.bannerFrame}>
            <ScrollView key={currentState} ref={bannerScroll} horizontal pagingEnabled showsHorizontalScrollIndicator={false}
              onScroll={({ nativeEvent }) => setBannerPage(Math.round(nativeEvent.contentOffset.x / listWidth))}
              scrollEventThrottle={32} accessibilityLabel="Storefront highlights">
              {banners.map((item, index) => <BannerSlide key={item.id} item={item} index={index} width={listWidth} />)}
            </ScrollView>
          </View>
          {banners.length > 1 ? (
            <View style={styles.bannerPages}>
              {banners.map((item, index) => (
                <Pressable key={item.id} style={styles.bannerPage} accessibilityRole="button"
                  accessibilityLabel={item.title} accessibilityState={{ selected: index === bannerPage }}
                  onPress={() => bannerScroll.current?.scrollTo({ x: listWidth * index, animated: true })}>
                  <View style={[styles.bannerPageMarker, index === bannerPage && styles.bannerPageActive]} />
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Categories */}
      {validCategories.length > 0 ? (
        <View style={styles.categoriesSection}>
          <Text style={styles.categorySectionTitle}>Shop by category</Text>
          <FlatList
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.categoryRail}
            data={[{ id: "all", name: "All departments", icon: "" }, ...validCategories]}
            keyExtractor={(cat) => cat.id}
            renderItem={({ item }) => (
              <CategoryChip
                item={item}
                selected={selectedCat === item.id}
                onSelectCat={onSelectCat}
              />
            )}
          />
        </View>
      ) : null}

      {/* Section title */}
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>
          {selectedCat === "all" ? "Shop the catalog" : validCategories.find(c => c.id === selectedCat)?.name ?? "Shop the catalog"}
        </Text>
        {products !== null && <Text style={styles.sectionCount}>{filtered.length} items</Text>}
      </View>
    </>
  ), [banners, currentState, listWidth, bannerPage, validCategories, selectedCat, search, products, filtered.length, onSelectCat]);

  if (!stateHydrated || !currentState) {
    return (
      <View style={[styles.screen, styles.centerContent]}>
        <ActivityIndicator size="large" color={PRIMARY_COLOR} />
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" />

      <View style={[styles.appBar, { paddingTop: insets.top + 10 }]}><View style={styles.appBarInner}>
        <View style={styles.appBarTop}>
          <View style={styles.brandBlock}>
            <Wordmark light />
            <Pressable accessibilityRole="button" onPress={handleChangeState} style={styles.stateSelector}>
              <Ionicons name="location-outline" size={15} color={colors.accent} />
              <Text style={styles.stateSelectorText} numberOfLines={1}>{currentState}</Text>
              <Ionicons name="chevron-down" size={16} color="#fff" />
            </Pressable>
          </View>
          <View style={styles.appBarRight}>
            <Pressable accessibilityRole="button" accessibilityLabel="Open cart"
              style={[styles.iconBtn, { flexDirection: 'row' }]} 
              onPress={() => router.push(ROUTES.cart)}
              hitSlop={{ top: 15, bottom: 15, left: 15, right: 15 }}
            >
              <Ionicons name="cart-outline" size={24} color="#fff" pointerEvents="none" />
              <CartDot count={totalItems} />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Open account menu" style={styles.iconBtn} onPress={handleAccountPress}>
              <Ionicons name="person-circle-outline" size={26} color="#fff" />
            </Pressable>
          </View>
        </View>

        {/* Search bar */}
        <View style={styles.searchBar}>
          <Ionicons name="search" size={20} color={TEXT_MUTED} style={styles.searchIcon} />
          <TextInput
            style={styles.searchInput}
            placeholder={`Search for groceries, fruits...`}
            placeholderTextColor={TEXT_MUTED}
            value={search}
            onChangeText={setSearch}
          />
          {search.length > 0 ? (
            <Pressable onPress={() => setSearch("")} style={{ padding: 4 }}>
              <Ionicons name="close-circle" size={18} color={TEXT_MUTED} />
            </Pressable>
          ) : null}
        </View>
      </View></View>

      <FlatList
        data={filtered}
        keyExtractor={keyExtractor}
        renderItem={renderProduct}
        key={columns}
        style={styles.catalogList}
        numColumns={columns}
        columnWrapperStyle={styles.columnWrapper}
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: totalItems > 0
              ? insets.bottom + MAIN_TABS_HEIGHT + CART_BAR_HEIGHT + 16
              : insets.bottom + MAIN_TABS_HEIGHT + 24 }
        ]}
        ListHeaderComponent={ListHeader}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            {products === null ? (
              loadFailed ? (
                <>
                  <Text style={styles.emptyText}>Couldn’t load products from {currentState}.</Text>
                  <Pressable onPress={handleRetry} style={styles.retryBtn}>
                    <Text style={styles.retryBtnText}>Retry</Text>
                  </Pressable>
                </>
              ) : (
                <>
                  <ActivityIndicator color={PRIMARY_COLOR} />
                  <Text style={styles.loadingText}>Loading fresh products from {currentState}...</Text>
                </>
              )
            ) : (
              <>
                <Text style={styles.emptyEmoji}>No items</Text>
                <Text style={styles.emptyText}>
                  {search.length > 0
                    ? `No matches for "${search}".`
                    : selectedCat !== "all"
                      ? "No products available in this category."
                      : "No products available yet."}
                </Text>
              </>
            )}
          </View>
        }
        showsVerticalScrollIndicator={false}
        maxToRenderPerBatch={10}
        initialNumToRender={10}
        windowSize={5}
        updateCellsBatchingPeriod={30}
      />

      {totalItems > 0 && (
        <View style={[styles.cartBarContainer, { bottom: insets.bottom + MAIN_TABS_HEIGHT + 12 }]}>
          <View style={styles.cartBarInner}>
            <View style={styles.cartBarLeft}>
              <View style={styles.cartBarIconWrap}>
                <Ionicons name="cart" size={24} color="#fff" />
              </View>
              <View>
                <Text style={styles.cartBarItems}>{totalItems} item{totalItems > 1 ? "s" : ""}</Text>
                <Text style={styles.cartBarTotal}>
                  {formatRupees(cartStore.totalPrice)}
                </Text>
              </View>
            </View>
            <Pressable style={styles.cartBarBtn} onPress={() => router.push(ROUTES.cart)}>
              <Text style={styles.cartBarBtnText}>View Cart</Text>
              <Ionicons name="chevron-forward" size={16} color="#fff" />
            </Pressable>
          </View>
        </View>
      )}
      <MainTabs active="dashboard" />
      
      <Modal
        visible={isAccountModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsAccountModalVisible(false)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setIsAccountModalVisible(false)}>
          <Pressable style={styles.modalContent} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.modalTitle}>Your Account</Text>
            <Text style={styles.modalSubtitle}>Delivering to {currentState || "your selected location"}.</Text>

            <View style={styles.modalActionsContainer}>
              <View style={styles.modalCancelWrapper}>
                <Pressable
                  style={styles.modalCancelBtn}
                  onPress={() => setIsAccountModalVisible(false)}
                >
                  <Text style={styles.modalCancelText}>CANCEL</Text>
                </Pressable>
              </View>

              <View style={styles.modalActionsRight}>
                <Pressable
                  style={styles.modalActionBtn}
                  onPress={() => {
                    setIsAccountModalVisible(false);
                    handleLogout();
                  }}
                >
                  <Text style={[styles.modalActionText, { color: colors.danger }]}>SIGN OUT</Text>
                </Pressable>
                <Pressable
                  style={styles.modalActionBtn}
                  onPress={() => {
                    setIsAccountModalVisible(false);
                    handleChangeState();
                  }}
                >
                  <Text style={styles.modalActionText}>CHANGE LOCATION</Text>
                </Pressable>
                {isAdmin && (
                  <Pressable
                    style={styles.modalActionBtn}
                    onPress={() => {
                      setIsAccountModalVisible(false);
                      router.push("/admin/dashboard");
                    }}
                  >
                    <Text style={styles.modalActionText}>ADMIN PANEL</Text>
                  </Pressable>
                )}
              </View>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: BG_COLOR },
  centerContent: { justifyContent: "center", alignItems: "center", padding: 24 },
  loadingText: { color: TEXT_MUTED, marginTop: 16, fontSize: 15, fontWeight: "500" },
  
  // App Bar
  appBar: { backgroundColor: colors.primaryDark, paddingBottom: 14, paddingHorizontal: 16 },
  appBarInner: { width: "100%", maxWidth: layout.storefrontWidth - 32, alignSelf: "center" },
  appBarTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 12 },
  brandBlock: { flex: 1, gap: 6 },
  stateSelector: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", maxWidth: "100%", gap: 5, minHeight: 32 },
  stateSelectorText: { color: colors.canvas, fontSize: 13, fontWeight: "700", flexShrink: 1 },
  appBarRight: { flexDirection: "row", gap: 6, alignItems: "center" },
  iconBtn: { width: 44, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
  cartDot: {
    marginLeft: -10, marginTop: -4,
    backgroundColor: colors.danger,
    borderRadius: 9, width: 18, height: 18,
    alignItems: "center", justifyContent: "center",
    borderWidth: 1.5, borderColor: PRIMARY_COLOR,
    zIndex: 99, elevation: 10,
  },cartDotText: { color: "#fff", fontSize: 10, fontWeight: "800" },

  // Search
  searchBar: { flexDirection: "row", alignItems: "center", backgroundColor: colors.primaryTint, borderRadius: 18, paddingHorizontal: 14, height: 46, borderWidth: 1, borderColor: "rgba(255,255,255,0.55)" },
  searchIcon: { marginRight: 6 },
  searchInput: { flex: 1, color: TEXT_DARK, fontSize: 15, fontWeight: "500" },

  catalogList: { width: "100%", maxWidth: layout.storefrontWidth, alignSelf: "center" },
  listContent: { paddingHorizontal: 16, backgroundColor: BG_COLOR },
  columnWrapper: { gap: GRID_GAP, marginBottom: GRID_GAP },
  bannerSection: { marginTop: 18, marginBottom: 16 },
  bannerFrame: { borderRadius: layout.radius, overflow: "hidden" },
  bannerPages: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center" },
  bannerPage: { minWidth: 32, minHeight: 32, alignItems: "center", justifyContent: "center" },
  bannerPageMarker: { width: 9, height: 5, borderRadius: 3, backgroundColor: colors.border },
  bannerPageActive: { width: 20, backgroundColor: colors.primary },
  bannerSlide: { minHeight: 172, padding: 18, flexDirection: "row", alignItems: "center", gap: 10 },
  bannerContent: { flex: 1 },
  bannerTitle: { fontFamily: type.display, fontSize: 29, lineHeight: 34 },
  bannerSub: { fontSize: 14, lineHeight: 20, marginTop: 7 },
  bannerArtwork: { width: 80, height: 95, justifyContent: "center", alignItems: "center" },
  bannerOutline: { position: "absolute", width: 49, height: 49, top: 8, right: 6, borderRadius: 10, borderWidth: 1, borderColor: colors.accentInk, transform: [{ rotate: "-16deg" }] },
  bannerOutlineOffset: { top: 37, right: 18, borderColor: colors.subtle },
  bannerTile: { width: 45, height: 45, borderRadius: 11, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center", transform: [{ rotate: "-16deg" }] },
  categoriesSection: { marginTop: 12 },
  categorySectionTitle: { color: TEXT_DARK, fontFamily: type.display, fontSize: 23, marginBottom: 9 },
  categoryRail: { gap: 8 },
  categoryItem: { flexDirection: "row", minHeight: 48, maxWidth: 190, alignItems: "center", gap: 6, paddingHorizontal: 10, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  categorySelected: { borderColor: PRIMARY_COLOR, backgroundColor: colors.primarySoft },
  categoryIcon: { width: 34, height: 32 },
  categoryEmoji: { fontSize: 18 },
  categoryLabel: { flexShrink: 1, color: TEXT_MUTED, fontSize: 13, fontWeight: "700" },
  categoryLabelSelected: { color: PRIMARY_COLOR },
  sectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 22, marginBottom: 12 },
  sectionTitle: { flexShrink: 1, color: TEXT_DARK, fontFamily: type.display, fontSize: 27 },
  sectionCount: { color: TEXT_MUTED, fontSize: 13, fontWeight: "500" },
  card: { backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 9 },
  cardImage: { width: "100%", aspectRatio: 1.22, backgroundColor: colors.primaryTint, borderRadius: 10, marginBottom: 10, overflow: "hidden" },
  cardName: { color: TEXT_DARK, fontSize: 14, fontWeight: "600", lineHeight: 18, marginBottom: 4 },
  cardMetaRow: { flexDirection: "row", alignItems: "center", gap: 5, marginBottom: 8, flexWrap: "wrap" },
  cardUnit: { color: TEXT_MUTED, fontSize: 12 },
  cityBadge: { flexDirection: "row", alignItems: "center", gap: 2, maxWidth: "100%", backgroundColor: colors.canvas, paddingHorizontal: 4, paddingVertical: 2, borderRadius: 4 },
  cityText: { color: TEXT_MUTED, fontSize: 10, fontWeight: "600", flexShrink: 1 },
  cardBottom: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: "auto", gap: 5, flexWrap: "wrap" },
  cardPrice: { color: TEXT_DARK, fontSize: 15, fontWeight: "800" },
  disabledAddBtn: { backgroundColor: colors.canvas, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 6 },
  disabledAddBtnText: { color: colors.subtle, fontSize: 12, fontWeight: "700" },
  
  // Qty Controls
  addBtn: { backgroundColor: "#fff", borderWidth: 1, borderColor: PRIMARY_COLOR, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 8 },
  addBtnText: { color: PRIMARY_COLOR, fontSize: 13, fontWeight: "900", textTransform: "uppercase" },
  qtyControl: { flexDirection: "row", alignItems: "center", backgroundColor: PRIMARY_COLOR, borderRadius: 6, overflow: "hidden" },
  qtyBtn: { paddingHorizontal: 10, paddingVertical: 6 },
  qtyBtnText: { color: "#fff", fontSize: 14, fontWeight: "800" },
  qtyValue: { color: "#fff", fontSize: 13, fontWeight: "800", minWidth: 16, textAlign: "center" },

  // Empty/Error
  emptyState: { alignItems: "center", paddingVertical: 40, paddingHorizontal: 20 },
  emptyEmoji: { color: colors.ink, fontFamily: type.display, fontSize: 25, marginBottom: 8 },
  emptyText: { color: TEXT_MUTED, fontSize: 15, textAlign: "center", fontWeight: "500" },
  retryBtn: { marginTop: 20, backgroundColor: PRIMARY_COLOR, paddingHorizontal: 24, paddingVertical: 10, borderRadius: 8 },
  retryBtnText: { color: "#fff", fontWeight: "700", fontSize: 14 },

  // Cart bar
  cartBarContainer: {
    position: "absolute",
    left: 16,
    right: 16,
    paddingVertical: 8,
    // bottom is set dynamically in JSX
  },
  cartBarInner: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: PRIMARY_COLOR, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 14, elevation: 8, shadowColor: "#000", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.18, shadowRadius: 12 },
  cartBarLeft: { flexDirection: "row", alignItems: "center", gap: 12 },
  cartBarIconWrap: { backgroundColor: "rgba(255,255,255,0.2)", padding: 8, borderRadius: 8 },
  cartBarItems: { color: "rgba(255,255,255,0.9)", fontSize: 12, fontWeight: "600", marginBottom: 2 },
  cartBarTotal: { color: "#fff", fontSize: 18, fontWeight: "900" },
  cartBarBtn: { flexDirection: "row", alignItems: "center", gap: 4 },
  cartBarBtnText: { color: "#fff", fontSize: 15, fontWeight: "800" },

  // Modal Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.4)",
    justifyContent: "center",
    alignItems: "center",
  },
  modalContent: {
    width: "85%",
    backgroundColor: "#fff",
    borderRadius: 12,
    padding: 24,
    elevation: 5,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: "800",
    color: TEXT_DARK,
    marginBottom: 8,
  },
  modalSubtitle: {
    fontSize: 14,
    color: TEXT_MUTED,
    marginBottom: 24,
  },
  modalActionsContainer: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    marginTop: 8,
  },
  modalCancelWrapper: {
    justifyContent: "flex-end",
  },
  modalActionsRight: {
    alignItems: "flex-end",
    gap: 16,
  },
  modalActionBtn: {
    paddingVertical: 8,
    paddingHorizontal: 8,
  },
  modalActionText: {
    fontSize: 14,
    fontWeight: "700",
    color: PRIMARY_COLOR,
  },
  modalCancelBtn: {
    paddingVertical: 8,
    paddingHorizontal: 8,
  },
  modalCancelText: {
    fontSize: 14,
    fontWeight: "700",
    color: TEXT_MUTED,
  },
});

// Trigger hot reload














