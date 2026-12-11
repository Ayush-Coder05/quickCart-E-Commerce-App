import { colors } from "../../brand";
// app/admin/products.tsx
//
// Admin Products CRUD via MongoDB FastAPI backend (/api/products)
// Product fields: title/name, categoryId, description, imageUrl, price, stock,
//                 availability, serviceCity, stateName, etc.

import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { approvedMediaUrl, ProductImage } from "../../components/ProductImage";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "../../utils/api";
import { ROUTES } from "../../utils/routes";
import { useAdminQuery } from "../../utils/useAdminQuery";
import type { ImagePickerAsset } from "expo-image-picker";
import {
  createProductWithPhoto, updateProductPhoto, useProductPhotos, useStockRevision,
} from "../../services/productPhotos";
import { AdminHeader } from "../../components/admin/AdminHeader";
import { AdminLoadError } from "../../components/admin/AdminLoadError";
import { AdminDrawer } from "../../components/admin/AdminDrawer";
import { CrudModal, FieldDef } from "../../components/admin/CrudModal";
import { formatRupees } from "../../utils/currency";

const PRIMARY = colors.primary;
const BG      = colors.canvas;

interface Product {
  id:           string;
  documentId:   string;
  state:        string;
  name:         string;
  categoryId:   string;
  description:  string;
  imageUrl:     string;
  emoji:        string;
  price:        number;
  stock:        number;
  source:       "root" | "state";
  availability: string;
  configuredAvailability: string;
  serviceCity:  string;
  serviceArea: string;
  addressId: string;
  serviceAddress: string;
  postalCode: string;
  availableAddresses: ProductAddress[];
  allocationInventory: AllocationInventory | null;
  allocationCount: number;
  locationSearch: string[];
  inventory?: {
    masterId: string | null;
    isGlobal: boolean;
    isAllocationMaster: boolean;
    totalStock: number | null;
    allocatedStock: number;
    unallocatedStock: number | null;
    needsCorrection: boolean;
    issue: string | null;
  };
  createdAt?:   any;
  updatedAt?:   any;
}

interface ProductAddress {
  state: string;
  city: string;
  serviceAddress: string;
  postalCode: string;
}

interface InventoryPreview {
  mode: "proportional" | "equal";
  masterId: string | null;
  token: string;
  changedLocations: number;
  manualReviewCount: number;
  groups: {
    id: string;
    name: string;
    totalStock: number;
    allocatedBefore: number;
    allocatedAfter: number;
    locations: { id: string; label: string; before: number; after: number }[];
  }[];
}

const CORRECTION_URL = "/api/products/inventory-corrections";
const ALLOCATION_LIMIT_ERROR = "Allocations exceed the total stock. Increase total stock or reduce state allocations.";

interface AllocationInventory {
  masterId: string;
  totalStock: number;
  locations: { id: string; label: string; stock: number; availability: string }[];
  states: string[];
}

const AVAILABILITY_OPTIONS = [
  { label: "Available", value: "available" },
  { label: "Disabled", value: "out_of_stock" },
];

const FIELDS: FieldDef[] = [
  { key: "state",        label: "State Name",         type: "text",      placeholder: "e.g. Uttar Pradesh", required: true },
  { key: "name",         label: "Product Name",       type: "text",      placeholder: "e.g. Organic Milk",  required: true },
  { key: "categoryId",   label: "Category ID",        type: "text",      placeholder: "e.g. dairy_bakery",  required: true },
  { key: "imageUrl",     label: "Product Image",      type: "image" },
  { key: "description",  label: "Description",        type: "multiline", placeholder: "Short description..." },
  { key: "emoji",        label: "Emoji (fallback)",   type: "text",      placeholder: "e.g. 🍞" },
  { key: "price",        label: "Price (₹)",          type: "number",    placeholder: "e.g. 49",            required: true, keyboardType: "numeric" },
  { key: "stock",        label: "Stock Qty",          type: "number",    placeholder: "e.g. 100",           required: true, keyboardType: "numeric" },
  {
    key: "availability", label: "Availability", type: "select", required: true,
    options: AVAILABILITY_OPTIONS,
  },
  { key: "serviceCity", label: "Service City", type: "text", placeholder: "e.g. Varanasi" },
  { key: "serviceArea", label: "Service area or PIN", type: "text", placeholder: "Optional" },
  { key: "serviceAddress", label: "Service Address", type: "multiline", placeholder: "House or building and street" },
  { key: "postalCode", label: "PIN Code", type: "text", keyboardType: "numeric", placeholder: "Optional" },
  { key: "addressId", label: "Delivery address ID", type: "text", placeholder: "Optional address-specific allocation" },
];

const LOCATION_FIELDS = new Set(["state", "serviceCity", "serviceArea", "serviceAddress", "postalCode", "addressId"]);

function parseStock(value: unknown) {
  const text = String(value ?? "").trim();
  return /^\d+$/.test(text) && Number(text) <= 2_147_483_647 ? Number(text) : null;
}

function stockAmount(value: unknown) {
  const stock = parseStock(value);
  if (stock === null) throw new Error("Stock must be a non-negative whole number.");
  return stock;
}

function allocationTotals(form: Record<string, unknown>, locations: AllocationInventory["locations"]) {
  const total = parseStock(form.totalStock);
  const amounts = locations.map(({ id }) => parseStock(form[`location:${id}`]));
  const allocated = amounts.some((amount) => amount === null)
    ? null : amounts.reduce<number>((sum, amount) => sum + (amount ?? 0), 0);
  const unallocated = total === null || allocated === null ? null : total - allocated;
  return { allocated, unallocated };
}

export default function ProductsScreen() {
  const insets = useSafeAreaInsets();
  const { dashboard } = useLocalSearchParams<{ dashboard?: string }>();
  const availableOnly = dashboard === "available";
  const [drawerOpen,  setDrawerOpen]  = useState(false);
  const [search,      setSearch]      = useState("");
  const [modalOpen,   setModalOpen]   = useState(false);
  const [editItem,    setEditItem]    = useState<Product | null>(null);
  const [saving,      setSaving]      = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [expandedProducts, setExpandedProducts] = useState<Set<string>>(() => new Set());
  const [allocationEdit, setAllocationEdit] = useState<AllocationInventory | null>(null);
  const [allocationLoading, setAllocationLoading] = useState(false);
  const [preview, setPreview] = useState<InventoryPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [expandedGroup, setExpandedGroup] = useState<string | null>(null);
  const [correctionError, setCorrectionError] = useState("");
  const [correctionSuccess, setCorrectionSuccess] = useState("");
  const stockRevision = useStockRevision();

  const { data, failed, loading, refreshing, reload: fetchProducts, reloadData } = useAdminQuery<{
    success: boolean; products: any[];
  }>(`/api/orders/stats/available${availableOnly ? "?grouped=true" : ""}`, stockRevision);
  const photos = useProductPhotos();
  const products = useMemo(() => (data?.products ?? []).map((product): Product => ({
    id: product.id || product._id,
    documentId: product._id || product.id,
    state: product.stateName || product.state || "",
    name: product.title || product.name || "",
    categoryId: product.categoryId || "",
    description: product.description || "",
    imageUrl: photos.get(product.id || product._id)?.imageUrl ?? product.imageUrl ?? "",
    emoji: product.emoji || "🛍️",
    price: Number(product.price || 0),
    stock: Number(product.stock ?? 0),
    source: "root",
    availability: product.availability || "available",
    configuredAvailability: product.configuredAvailability || product.availability || "available",
    inventory: product.inventory,
    serviceCity: product.city || product.serviceCity || "",
    serviceArea: product.serviceArea || "",
    addressId: product.addressId || "",
    serviceAddress: typeof product.serviceAddress === "string" ? product.serviceAddress : "",
    postalCode: String(product.postalCode || ""),
    availableAddresses: product.availableAddresses ?? [],
    allocationInventory: product.allocationInventory ?? null,
    allocationCount: product.allocationCount ?? 0,
    locationSearch: product.locationSearch ?? [],
    createdAt: product.createdAt,
    updatedAt: photos.get(product.id || product._id)?.updatedAt ?? product.photoUpdatedAt ?? product.updatedAt,
  })).sort((a, b) => a.state.localeCompare(b.state) || a.name.localeCompare(b.name)), [data, photos]);
  const query = search.trim().toLowerCase();
  const filtered = query ? products.filter((product) => [
    product.name, product.state, product.serviceCity, ...(product.allocationInventory?.states ?? []), ...product.locationSearch,
    ...product.availableAddresses.flatMap(({ state, city, serviceAddress, postalCode }) => [state, city, serviceAddress, postalCode]),
  ].some((value) => value.toLowerCase().includes(query))) : products;

  const toggleProduct = (id: string) => setExpandedProducts((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const openAdd = () => {
    setSubmitError("");
    setEditItem(null);
    setModalOpen(true);
  };

  const openEdit = (p: Product) => {
    setSubmitError("");
    setEditItem(p);
    setModalOpen(true);
  };

  const handleSave = async (data: Record<string, unknown>) => {
    try {
      setSaving(true);
      setSubmitError("");
      const stock = stockAmount(data.stock);
      const draft = (data.imageUrl ?? "") as string | ImagePickerAsset;
      const imageChanged = !editItem || typeof draft !== "string" || draft.trim() !== editItem.imageUrl.trim();
      if (imageChanged && typeof draft === "string" && draft.trim() && !approvedMediaUrl(draft)) {
        setSubmitError("Use an approved supplier image link or upload a photo you have permission to publish.");
        return;
      }
      const changed = (key: keyof Product) => !editItem ||
        String(data[key] ?? "").trim() !== String(
          key === "availability" ? editItem.configuredAvailability : editItem[key] ?? "",
        ).trim();

      const state   = String(data.state ?? "").trim();
      const stateId = state.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
      const name    = String(data.name ?? "").trim();
      const city    = String(data.serviceCity ?? "").trim();
      const postalCode = String(data.postalCode ?? "").trim();
      if (postalCode && !/^\d{6}$/.test(postalCode)) {
        setSubmitError("Enter a six-digit PIN code.");
        return;
      }

      const productData = {
        title:        name,
        name:         name,
        categoryId:   String(data.categoryId ?? "").trim(),
        categoryName: String(data.categoryId ?? "").trim(),
        description:  String(data.description ?? "").trim(),
        emoji:        String(data.emoji ?? "").trim(),
        price:        Number(data.price) || 0,
        availability: String(data.availability ?? "available"),
        serviceCity:  city,
        serviceArea:  String(data.serviceArea ?? "").trim(),
        serviceAddress: String(data.serviceAddress ?? "").trim(),
        postalCode,
        addressId:    String(data.addressId ?? "").trim(),
        city:         city,
        stateName:    state,
        stateId:      stateId,
        updatedAt:    new Date().toISOString(),
      };

      let photoMessage: string | undefined;
      let detailsChanged = !editItem;
      if (editItem) {
        const updates = {
          ...(changed("name") ? { title: name, name } : {}),
          ...(changed("categoryId") ? { categoryId: productData.categoryId, categoryName: productData.categoryName } : {}),
          ...(changed("description") ? { description: productData.description } : {}),
          ...(changed("emoji") ? { emoji: productData.emoji } : {}),
          ...(changed("price") ? { price: productData.price } : {}),
          ...(changed("availability") ? { availability: productData.availability } : {}),
          ...(changed("serviceCity") ? { serviceCity: city, city } : {}),
          ...(changed("serviceArea") ? { serviceArea: productData.serviceArea } : {}),
          ...(changed("serviceAddress") ? { serviceAddress: productData.serviceAddress } : {}),
          ...(changed("postalCode") ? { postalCode: productData.postalCode } : {}),
          ...(changed("addressId") ? { addressId: productData.addressId } : {}),
          ...(changed("state") ? { stateName: state, stateId } : {}),
          ...(stock !== editItem.stock ? { stock, expectedStock: editItem.stock } : {}),
        };
        detailsChanged = Object.keys(updates).length > 0;
        if (detailsChanged) {
          await api.put(`/api/products/${encodeURIComponent(editItem.documentId)}`, {
            ...updates, updatedAt: productData.updatedAt,
          });
        }
        if (imageChanged) photoMessage = await updateProductPhoto(editItem.documentId, draft);
      } else {
        await createProductWithPhoto({
          ...productData, stock, parentProductId: data.parentProductId || undefined,
        }, draft);
      }

      setModalOpen(false);
      if (detailsChanged) void fetchProducts();

      if (photoMessage) {
        Alert.alert(photoMessage);
        return;
      }

      Alert.alert(
        editItem ? "Product updated successfully" : "Product Added",
        editItem
          ? `"${name}" has been updated successfully.`
          : `"${name}" has been added successfully.`,
      );
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Could not save product.");
    } finally {
      setSaving(false);
    }
  };

  const masters = products.filter((product) => product.inventory?.isGlobal && product.inventory.masterId);
  const hideLocationFields = editItem?.inventory?.isAllocationMaster && (availableOnly || !editItem.inventory.isGlobal);
  const editFields: FieldDef[] = editItem ? (
    hideLocationFields ? FIELDS.filter(({ key }) => !LOCATION_FIELDS.has(key)) : FIELDS
  ) : [
    ...FIELDS,
    {
      key: "parentProductId", label: "Master inventory for a location", type: "select",
      options: [{ label: "Standalone or All", value: "" }, ...masters.map((master) => ({
        label: master.name, value: master.id,
      }))],
    },
  ];

  const openAllocations = async (masterId: string) => {
    setAllocationLoading(true);
    setCorrectionError("");
    setCorrectionSuccess("");
    setSubmitError("");
    try {
      const allocations = availableOnly
        ? (await reloadData())?.products.find((product) => (product._id || product.id) === masterId)?.allocationInventory
        : await api.get<AllocationInventory>(`/api/products/${encodeURIComponent(masterId)}/allocations`);
      if (allocations?.masterId !== masterId) throw new Error("Could not load the stock allocations.");
      setAllocationEdit(allocations);
    } catch (error) {
      setCorrectionError(error instanceof Error ? error.message : "Could not load the stock allocations.");
    } finally {
      setAllocationLoading(false);
    }
  };

  const saveAllocations = async (values: Record<string, unknown>) => {
    if (!allocationEdit) return;
    setSubmitError("");
    setSaving(true);
    try {
      const allocations = Object.fromEntries(allocationEdit.locations.map(({ id, stock, availability }) => {
        const nextAvailability = values[`availability:${id}`];
        const configured = availability === "available" ? "available" : "out_of_stock";
        return [id, {
          stock: stockAmount(values[`location:${id}`]), expectedStock: stock,
          ...(nextAvailability !== configured ? { availability: nextAvailability, expectedAvailability: availability } : {}),
        }];
      }));
      await api.put(`/api/products/${encodeURIComponent(allocationEdit.masterId)}/allocations`, {
        totalStock: stockAmount(values.totalStock), expectedTotalStock: allocationEdit.totalStock, allocations,
      });
      setAllocationEdit(null);
      setCorrectionSuccess("Stock allocations updated successfully.");
      await fetchProducts();
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Could not save the stock allocations.");
    } finally {
      setSaving(false);
    }
  };

  const openInventoryPreview = async (masterId?: string) => {
    setPreviewLoading(true);
    setCorrectionError("");
    setCorrectionSuccess("");
    setSubmitError("");
    setExpandedGroup(null);
    try {
      const query = masterId ? `mode=equal&masterId=${encodeURIComponent(masterId)}` : "mode=proportional";
      setPreview(await api.get<InventoryPreview>(`${CORRECTION_URL}/preview?${query}`));
    } catch (error) {
      setCorrectionError(error instanceof Error ? error.message : "Could not load the inventory preview.");
    } finally {
      setPreviewLoading(false);
    }
  };

  const applyInventoryPreview = async () => {
    if (!preview) return;
    if (!preview.changedLocations) {
      setPreview(null);
      return;
    }
    setSubmitError("");
    setSaving(true);
    try {
      const { mode, masterId, token } = preview;
      const result = await api.post<{ correctedProducts: number; changedLocations: number; backupId: string }>(
        CORRECTION_URL, { mode, masterId, token },
      );
      setPreview(null);
      setCorrectionSuccess(`Updated ${result.correctedProducts} product(s) across ${result.changedLocations} location records. Backup ID ${result.backupId}.`);
      await fetchProducts();
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Could not update inventory.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (p: Product) => {
    Alert.alert("Delete Product", `Delete "${p.name}"?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            await api.delete(`/api/products/${encodeURIComponent(p.documentId)}`);
            await fetchProducts();
            Alert.alert("Success", "Product deleted successfully.");
          } catch (err: any) {
            Alert.alert("Error", err.message || "Could not delete product.");
          }
        },
      },
    ]);
  };

  const renderItem = ({ item }: { item: Product }) => {
    const expanded = expandedProducts.has(item.documentId);
    const allocations = allocationEdit?.masterId === item.documentId ? allocationEdit : item.allocationInventory;
    const states = allocations?.states ?? [];
    const stateCountLabel = `${states.length} ${states.length === 1 ? "State / UT" : "States / UTs"}`;
    const badge = item.availability === "available"
      ? { label: "Available", color: colors.primaryDark, backgroundColor: colors.primarySoft }
      : item.availability === "out_of_stock"
        ? { label: "Out of Stock", color: colors.danger, backgroundColor: "#FEE2E2" }
        : { label: "Disabled", color: "#374151", backgroundColor: colors.canvas };
    return (
    <View style={styles.card}>
      <View style={styles.thumbBox}>
        <ProductImage uri={item.imageUrl} updatedAt={item.updatedAt} label={item.name} iconSize={23} />
      </View>
      <View style={styles.cardBody}>
        <View style={styles.cardHeader}>
          <Text style={[styles.cardName, styles.cardTitle]} numberOfLines={2}>{item.name}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={`Edit ${item.name}`}
            onPress={() => openEdit(item)} style={styles.actionBtn}>
            <Ionicons name="create-outline" size={18} color={PRIMARY} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={`Delete ${item.name}`}
            onPress={() => handleDelete(item)} style={styles.actionBtn}>
            <Ionicons name="trash-outline" size={18} color={colors.danger} />
          </Pressable>
        </View>
        {availableOnly ? (
          <Pressable accessibilityRole="button" accessibilityState={{ expanded }} aria-expanded={expanded}
            accessibilityLabel={`All, ${stateCountLabel}, ${item.name}`}
            onPress={() => toggleProduct(item.documentId)} style={styles.folder}>
            <Ionicons name={expanded ? "folder-open-outline" : "folder-outline"} size={17} color={PRIMARY} />
            <Text style={styles.folderLabel}>All</Text>
            <Text style={styles.folderCount}>{stateCountLabel}</Text>
            <Ionicons name={expanded ? "chevron-up" : "chevron-down"} size={15} color={colors.ink} />
          </Pressable>
        ) : <Text style={styles.cardMeta}>{[item.state, item.serviceCity].filter(Boolean).join(" · ")}</Text>}
        {availableOnly || item.inventory?.isAllocationMaster ? (
          <>
            <Text style={styles.cardMeta}>Total Stock: {item.inventory?.totalStock ?? item.stock}  ·  {formatRupees(item.price)}</Text>
            <Text style={styles.cardMeta}>Allocated Stock: {item.inventory?.allocatedStock ?? "—"}</Text>
            <Text style={styles.cardMeta}>Unallocated Stock: {item.inventory?.unallocatedStock ?? "—"}</Text>
          </>
        ) : (
          <Text style={styles.cardMeta}>Stock: {item.stock} / {item.inventory?.totalStock ?? "—"}  ·  {formatRupees(item.price)}</Text>
        )}
        {availableOnly && expanded && (
          <View style={styles.stateList}>
            {states.length === 0 ? <Text style={styles.cardMeta}>No states or UTs in allocations</Text> : states.map((state) => (
              <Text key={state} style={styles.stateName}>{state}</Text>
            ))}
          </View>
        )}
        {item.inventory?.masterId === item.documentId && (
          <>
            <Pressable accessibilityRole="button" disabled={allocationLoading || previewLoading}
              onPress={() => void openAllocations(item.documentId)}>
              <Text style={styles.stockAction}>Edit allocations</Text>
            </Pressable>
            {(availableOnly ? item.allocationCount > 0 : products.some((location) => (
              location.documentId !== item.documentId && location.inventory?.masterId === item.documentId
            ))) && (
              <Pressable accessibilityRole="button" disabled={previewLoading || allocationLoading}
                onPress={() => void openInventoryPreview(item.documentId)}>
                <Text style={styles.stockAction}>Preview equal distribution</Text>
              </Pressable>
            )}
          </>
        )}
        {item.inventory?.needsCorrection && (
          <Text style={styles.stockIssue}>Inventory needs correction. {item.inventory.issue}</Text>
        )}
        <View style={[styles.availBadge, { backgroundColor: badge.backgroundColor }]}>
          <Text style={[styles.availText, { color: badge.color }]}>
            {badge.label}
          </Text>
        </View>
      </View>
    </View>
    );
  };

  const emptyMessage = query ? "No results." : "No products. Tap + to add.";

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" />
      <AdminHeader
        title={availableOnly ? "Available Items" : "Products"}
        onBack={availableOnly ? () => router.dismissTo(ROUTES.adminDashboard) : undefined}
        onMenuPress={() => setDrawerOpen(true)}
      />

      {failed && <AdminLoadError message="Could not load products." onRetry={() => void fetchProducts()} />}

      <View style={styles.searchBar}>
        <Ionicons name="search-outline" size={18} color={colors.subtle} />
        <TextInput
          style={styles.searchInput}
          value={search}
          onChangeText={setSearch}
          placeholder="Search products..."
          placeholderTextColor={colors.subtle}
        />
        {search ? (
          <Pressable onPress={() => setSearch("")}>
            <Ionicons name="close-circle" size={18} color={colors.subtle} />
          </Pressable>
        ) : null}
      </View>

      {loading ? (
        <ActivityIndicator size="large" color={PRIMARY} style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(i) => i.documentId}
          renderItem={renderItem}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 80 }]}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => fetchProducts(true)} tintColor={PRIMARY} />}
          ListHeaderComponent={data ? (
            <View style={styles.inventoryTools}>
              <Pressable accessibilityRole="button" disabled={previewLoading || allocationLoading} onPress={() => void openInventoryPreview()}>
                <Text style={styles.stockAction}>Preview bulk correction</Text>
              </Pressable>
              {previewLoading && <ActivityIndicator color={PRIMARY} accessibilityLabel="Loading inventory preview" />}
              {allocationLoading && <ActivityIndicator color={PRIMARY} accessibilityLabel="Loading stock allocations" />}
              {correctionError ? <Text style={styles.stockIssue} accessibilityRole="alert">{correctionError}</Text> : null}
              {correctionSuccess ? <Text style={styles.stockAction} accessibilityRole="alert">{correctionSuccess}</Text> : null}
            </View>
          ) : undefined}
          ListEmptyComponent={data ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>{emptyMessage}</Text>
            </View>
          ) : undefined}
        />
      )}

      <Pressable accessibilityRole="button" accessibilityLabel="Add product" onPress={openAdd}
        style={[styles.fab, { bottom: insets.bottom + 20 }]}>
        <Ionicons name="add" size={28} color="#fff" />
      </Pressable>

      <CrudModal
        visible={!!preview}
        title={preview?.mode === "equal" ? "Equal distribution preview" : "Bulk inventory correction"}
        fields={[]}
        saving={saving}
        submitError={submitError}
        saveLabel={preview?.changedLocations ? "Confirm update" : "Done"}
        onCancel={() => setPreview(null)}
        onSave={applyInventoryPreview}
        renderSummary={() => preview && (
          <View>
            <Text style={styles.cardName}>
              {preview.changedLocations
                ? `${preview.groups.length} product(s), ${preview.changedLocations} location changes`
                : "No stock changes needed."}
            </Text>
            {preview.changedLocations > 0 && (
              <Text style={styles.cardMeta}>
                Confirm to back up the current allocations and apply the quantities below.
              </Text>
            )}
            {preview.manualReviewCount > 0 && (
              <Text style={styles.stockIssue}>{preview.manualReviewCount} product(s) require manual inventory review.</Text>
            )}
            {preview.groups.map((group) => (
              <View key={group.id} style={styles.previewGroup}>
                <Pressable accessibilityRole="button" accessibilityState={{ expanded: expandedGroup === group.id }}
                  onPress={() => setExpandedGroup(expandedGroup === group.id ? null : group.id)}>
                  <Text style={styles.cardName}>{group.name}</Text>
                  <Text style={styles.cardMeta}>Total Stock: {group.totalStock}</Text>
                  <Text style={styles.cardMeta}>Allocated Stock: {group.allocatedBefore} → {group.allocatedAfter}</Text>
                  <Text style={styles.cardMeta}>Unallocated Stock: {group.totalStock - group.allocatedBefore} → {group.totalStock - group.allocatedAfter}</Text>
                  <Text style={styles.stockAction}>{expandedGroup === group.id ? "Hide locations" : "Show locations"}</Text>
                </Pressable>
                {expandedGroup === group.id && group.locations.map((location) => (
                  <Text key={location.id} style={styles.cardMeta}>{location.label} · {location.before} → {location.after}</Text>
                ))}
              </View>
            ))}
          </View>
        )}
      />

      <CrudModal
        visible={modalOpen}
        title={editItem ? "Edit Product" : "Add Product"}
        fields={editFields}
        initial={editItem ? { ...editItem, availability: editItem.configuredAvailability } : { availability: "available", stock: 0 }}
        saving={saving}
        submitError={submitError}
        onSave={handleSave}
        onCancel={() => setModalOpen(false)}
      />
      <CrudModal
        visible={!!allocationEdit}
        title={(form) => {
          const total = parseStock(form.totalStock);
          return total === null ? "Edit allocations" : `Edit allocations · ${total} total units`;
        }}
        fields={[
          { key: "totalStock", label: "Total Stock", type: "number", required: true, renderAfter: (form) => {
            if (!allocationEdit) return null;
            const { allocated, unallocated } = allocationTotals(form, allocationEdit.locations);
            return (
              <View style={styles.allocationSummary}>
                <Text style={styles.cardMeta}>Allocated Stock: {allocated ?? "—"}</Text>
                <Text style={[styles.cardMeta, unallocated !== null && { color: unallocated < 0 ? colors.danger : colors.primaryDark }]}>
                  Unallocated Stock: {unallocated ?? "—"}
                </Text>
                {unallocated === null && <Text style={styles.stockIssue}>Enter a non-negative whole number in every stock field.</Text>}
                {unallocated !== null && unallocated < 0 && <Text style={styles.stockIssue}>{ALLOCATION_LIMIT_ERROR}</Text>}
              </View>
            );
          } },
          ...(allocationEdit?.locations ?? []).flatMap(({ id, label }): FieldDef[] => [
            { key: `location:${id}`, label, type: "number", required: true },
            { key: `availability:${id}`, label: `Availability · ${label}`, type: "select", options: AVAILABILITY_OPTIONS },
          ]),
        ]}
        initial={{
          totalStock: allocationEdit?.totalStock,
          ...Object.fromEntries((allocationEdit?.locations ?? []).map(({ id, stock }) => [`location:${id}`, stock])),
          ...Object.fromEntries((allocationEdit?.locations ?? []).map(({ id, availability }) => (
            [`availability:${id}`, availability === "available" ? "available" : "out_of_stock"]
          ))),
        }}
        canSave={(form) => {
          if (!allocationEdit) return false;
          const { unallocated } = allocationTotals(form, allocationEdit.locations);
          return unallocated !== null && unallocated >= 0;
        }}
        saving={saving}
        submitError={submitError}
        onSave={saveAllocations}
        onCancel={() => setAllocationEdit(null)}
      />

      <AdminDrawer isOpen={drawerOpen} onClose={() => setDrawerOpen(false)} activeRoute="/admin/products" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen:    { flex: 1, backgroundColor: BG },
  searchBar: {
    flexDirection: "row", alignItems: "center", gap: 8,
    margin: 16, backgroundColor: "#fff", borderRadius: 12,
    paddingHorizontal: 14, paddingVertical: 10,
    borderWidth: 1, borderColor: colors.border,
  },
  searchInput:  { flex: 1, fontSize: 14, color: colors.ink },
  list:         { paddingHorizontal: 16 },
  card: {
    flexDirection: "row", alignItems: "flex-start", gap: 12,
    backgroundColor: "#fff", borderRadius: 12, padding: 14, marginBottom: 10,
  },
  thumbBox: {
    width: 46, height: 46, borderRadius: 12, backgroundColor: colors.canvas,
    alignItems: "center", justifyContent: "center", overflow: "hidden",
  },
  cardBody:     { flex: 1, minWidth: 0 },
  cardHeader:   { flexDirection: "row", alignItems: "flex-start" },
  cardName:     { fontSize: 14, fontWeight: "700", color: colors.ink },
  cardTitle:    { flex: 1, paddingTop: 6 },
  cardMeta:     { fontSize: 12, color: colors.muted, marginTop: 2 },
  folder:       { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 36, paddingVertical: 4 },
  folderLabel:  { flex: 1, fontSize: 13, fontWeight: "700", color: colors.ink },
  folderCount:  { flexShrink: 1, textAlign: "right", fontSize: 12, color: colors.muted },
  stateList:    { borderLeftWidth: 1, borderLeftColor: colors.border, paddingLeft: 8, marginVertical: 6, gap: 6 },
  stateName:    { fontSize: 13, fontWeight: "600", color: colors.ink },
  stockIssue:   { color: colors.danger, fontSize: 12, marginVertical: 4 },
  stockAction:  { color: PRIMARY, fontSize: 12, fontWeight: "700", marginTop: 5 },
  inventoryTools: { marginBottom: 12 },
  allocationSummary: { marginTop: 10 },
  previewGroup: { borderTopWidth: 1, borderTopColor: colors.border, marginTop: 12, paddingTop: 12 },
  availBadge:   { marginTop: 6, alignSelf: "flex-start", paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 },
  availText:    { fontSize: 11, fontWeight: "700" },
  actionBtn:    { padding: 8 },
  emptyBox:     { padding: 40, alignItems: "center" },
  emptyText:    { color: colors.subtle, fontSize: 14 },
  fab: {
    position: "absolute", right: 20,
    width: 56, height: 56, borderRadius: 28,
    backgroundColor: PRIMARY, alignItems: "center", justifyContent: "center",
    shadowColor: "#000", shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2, shadowRadius: 8, elevation: 8,
  },
});
