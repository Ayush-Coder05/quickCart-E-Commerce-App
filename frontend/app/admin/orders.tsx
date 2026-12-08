import { colors } from "../../brand";
// ─────────────────────────────────────────────────────────────────────────────
//  app/admin/orders.tsx
//
//  Admin Orders screen via MongoDB FastAPI backend (/api/orders)
// ─────────────────────────────────────────────────────────────────────────────

import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "../../utils/api";
import { ROUTES } from "../../utils/routes";
import { useAdminQuery } from "../../utils/useAdminQuery";
import { AdminHeader } from "../../components/admin/AdminHeader";
import { AdminLoadError } from "../../components/admin/AdminLoadError";
import { AdminDrawer } from "../../components/admin/AdminDrawer";
import { formatRupees } from "../../utils/currency";
import { canUpdateOrderStatus, ORDER_STATUS_FLOW, OrderStatus } from "../../utils/orderStatus";

const PRIMARY = colors.primary;
const BG      = colors.canvas;

const STATUS_COLORS: Record<string, string> = {
  confirmed: colors.primary,
  preparing: "#F59E0B",
  packed:    "#8B5CF6",
  outForDelivery: "#6366F1",
  delivered: "#10B981",
  cancelled: colors.danger,
};

type StatusFilter = "All" | OrderStatus;
const STATUS_LABELS: StatusFilter[] = ["All", ...ORDER_STATUS_FLOW];

function formatStatus(status: string) {
  if (status === "outForDelivery") return "Out For Delivery";
  return status.charAt(0).toUpperCase() + status.slice(1);
}

const ADDRESS_LABELS: Record<string, string> = {
  fullName:      "Name",
  recipientName: "Name",
  line1:         "Address",
  houseFlat:     "House/Flat",
  streetArea:    "Street/Area",
  landmark:      "Landmark",
  address:       "Address",
  city:          "City",
  state:         "State",
  pincode:       "PIN",
  postalCode:    "PIN",
  phone:         "Phone",
  mobile:        "Mobile",
};

function formatAddressKey(key: string): string {
  return ADDRESS_LABELS[key] ?? key.replace(/([A-Z])/g, " $1").replace(/^./, (s) => s.toUpperCase());
}

interface Order {
  id:              string;
  orderId:         string;
  userId:          string;
  items:           { title: string; quantity: number; price: number }[];
  total:           number;
  status:          string;
  deliveryAddress: Record<string, string>;
  createdAt:       Date;
  cancelledBy?:    string;
  cancelledAt?:    Date;
}

export default function OrdersScreen() {
  const { dashboard } = useLocalSearchParams<{ dashboard?: string }>();
  if (dashboard === "revenue") return <Redirect href={ROUTES.adminRevenue} />;
  return <OrdersManagement key={dashboard} dashboard={dashboard} />;
}

function OrdersManagement({ dashboard }: { dashboard?: string }) {
  const insets = useSafeAreaInsets();
  const showActive = dashboard === "active";
  const fromDashboard = showActive || dashboard === "orders";
  const [drawerOpen,    setDrawerOpen]    = useState(false);
  const [search,        setSearch]        = useState("");
  const [statusFilter,  setStatusFilter]  = useState<StatusFilter>("All");
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [updating,      setUpdating]      = useState(false);
  const endpoint = showActive && statusFilter !== "All"
    ? `/api/orders/stats/active?status=${statusFilter}`
    : fromDashboard ? `/api/orders/stats/${dashboard}` : "/api/orders";

  const { data, failed, loading, refreshing, reload: fetchOrders } = useAdminQuery<{
    success: boolean; orders: any[];
  }>(endpoint);
  const orders = useMemo<Order[]>(() => (data?.orders ?? []).map((order) => ({
    id: order.orderId || order._id,
    orderId: order.orderId || order._id,
    userId: order.userId || "",
    items: order.items || [],
    total: order.total || 0,
    status: order.status === "pending" ? "confirmed" : (order.status || "confirmed"),
    deliveryAddress: order.deliveryAddress || {},
    createdAt: order.createdAt ? new Date(order.createdAt) : new Date(),
    cancelledBy: order.cancelledBy,
    cancelledAt: order.cancelledAt ? new Date(order.cancelledAt) : undefined,
  })), [data]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((order) => {
      const statusOk = statusFilter === "All" || order.status === statusFilter;
      const searchOk =
        !q ||
        order.id.toLowerCase().includes(q) ||
        order.userId.toLowerCase().includes(q) ||
        (order.deliveryAddress?.city ?? "").toLowerCase().includes(q);
      return statusOk && searchOk;
    });
  }, [search, statusFilter, orders]);

  const handleStatusUpdate = async (order: Order, newStatus: OrderStatus) => {
    if (updating || order.status === newStatus) return;
    if (!canUpdateOrderStatus(order.status as OrderStatus, newStatus)) {
      Alert.alert("Invalid transition", "Orders can only move to the next stage or be cancelled.");
      return;
    }
    try {
      setUpdating(true);
      const { order: saved } = await api.patch<{ order: { status: OrderStatus } }>(
        `/api/orders/${encodeURIComponent(order.orderId)}/status`, { status: newStatus },
      );
      setSelectedOrder((prev) => (prev?.id === order.id ? { ...prev, status: saved.status } : prev));
      await fetchOrders();
      Alert.alert("Status Updated", `Order status changed to ${formatStatus(saved.status)}`);
    } catch (error) {
      if ((error as { status?: number })?.status === 409) {
        setSelectedOrder((prev) => prev?.id === order.id ? null : prev);
        await fetchOrders();
      }
      Alert.alert("Error", error instanceof Error ? error.message : "Could not update order status.");
    } finally {
      setUpdating(false);
    }
  };

  const renderItem = ({ item }: { item: Order }) => (
    <Pressable onPress={() => setSelectedOrder(item)} style={styles.card}>
      <View style={{ flex: 1 }}>
        <Text style={styles.orderId}>#{item.id.slice(-8).toUpperCase()}</Text>
        <Text style={styles.orderMeta}>
          {item.createdAt.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
          {item.deliveryAddress?.city ? `  ·  ${item.deliveryAddress.city}` : ""}
        </Text>
        <Text style={styles.orderMeta}>{item.items.length} item{item.items.length !== 1 ? "s" : ""}</Text>
      </View>
      <View style={{ alignItems: "flex-end" }}>
        <Text style={styles.orderTotal}>{formatRupees(item.total)}</Text>
        <View style={[styles.statusBadge, { backgroundColor: (STATUS_COLORS[item.status] ?? colors.subtle) + "22" }]}>
          <Text style={[styles.statusText, { color: STATUS_COLORS[item.status] ?? colors.subtle }]}>
            {formatStatus(item.status)}
          </Text>
        </View>
      </View>
      <Ionicons name="chevron-forward" size={16} color={colors.border} style={{ marginLeft: 4 }} />
    </Pressable>
  );

  const title = showActive ? "Active Orders" : fromDashboard ? "Total Orders" : "Orders";
  const emptyMessage = statusFilter !== "All"
    ? `No ${formatStatus(statusFilter).toLowerCase()} orders found.`
    : showActive ? "No active orders found." : "No orders found.";

  return (
    <View style={{ flex: 1, backgroundColor: BG }}>
      <StatusBar barStyle="light-content" />
      <AdminHeader
        title={title}
        onBack={fromDashboard ? () => router.dismissTo(ROUTES.adminDashboard) : undefined}
        onMenuPress={() => setDrawerOpen(true)}
      />

      {failed && <AdminLoadError message="Could not load orders." onRetry={() => void fetchOrders()} />}

      {/* Search */}
      <View style={styles.searchBar}>
        <Ionicons name="search-outline" size={18} color={colors.subtle} />
        <TextInput
          style={styles.searchInput}
          value={search}
          onChangeText={setSearch}
          placeholder="Search by order ID or city..."
          placeholderTextColor={colors.subtle}
        />
        {search ? (
          <Pressable onPress={() => setSearch("")}>
            <Ionicons name="close-circle" size={18} color={colors.subtle} />
          </Pressable>
        ) : null}
      </View>

      {/* Status filter chips */}
      <View style={styles.filterRow}>
        {STATUS_LABELS.map((s) => (
          <Pressable
            key={s}
            onPress={() => setStatusFilter(s)}
            accessibilityRole="button"
            accessibilityState={{ selected: statusFilter === s }}
            style={[
              styles.filterChip,
              statusFilter === s && {
                backgroundColor: s === "All" ? PRIMARY : STATUS_COLORS[s] ?? PRIMARY,
              },
            ]}
          >
            <Text style={[styles.filterText, statusFilter === s && { color: "#fff" }]}>
              {showActive && s === "All" ? "All active" : formatStatus(s)}
            </Text>
          </Pressable>
        ))}
      </View>

      {loading ? (
        <View style={styles.loadingBox}>
          <ActivityIndicator size="large" color={PRIMARY} />
          <Text style={styles.loadingText}>Loading orders…</Text>
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(i) => i.id}
          renderItem={renderItem}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 24 }]}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => fetchOrders(true)} tintColor={PRIMARY} />}
          removeClippedSubviews
          windowSize={10}
          ListEmptyComponent={data ? (
            <View style={styles.emptyBox}>
              <Ionicons name="receipt-outline" size={40} color={colors.border} />
              <Text style={styles.emptyText}>{emptyMessage}</Text>
            </View>
          ) : undefined}
        />
      )}

      {/* ── Order Detail Modal ─────────────────────────────────────────────── */}
      <Modal
        visible={!!selectedOrder}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedOrder(null)}
      >
        <View style={styles.modalOverlay}>
          <Pressable style={{ flex: 1 }} onPress={() => setSelectedOrder(null)} />
          <View style={[styles.detailSheet, { paddingBottom: insets.bottom }]}>
            {/* Modal header */}
            <View style={styles.detailHeader}>
              <View>
                <Text style={styles.detailTitle}>
                  Order #{selectedOrder?.id.slice(-8).toUpperCase()}
                </Text>
                <Text style={styles.detailDate}>
                  {selectedOrder?.createdAt.toLocaleDateString("en-IN", {
                    day: "2-digit", month: "long", year: "numeric",
                  })}
                </Text>
              </View>
              <Pressable onPress={() => setSelectedOrder(null)} style={styles.closeBtn}>
                <Ionicons name="close" size={22} color="#374151" />
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={styles.detailBody} showsVerticalScrollIndicator={false}>
              {/* Status update */}
              <Text style={styles.detailSection}>Update Status</Text>
              <View style={styles.statusActions}>
                {ORDER_STATUS_FLOW.map((s) => {
                  const canTransit = canUpdateOrderStatus(
                    (selectedOrder?.status ?? "cancelled") as OrderStatus,
                    s,
                  );
                  const isActive = selectedOrder?.status === s;
                  return (
                    <Pressable
                      key={s}
                      disabled={updating || isActive || !canTransit}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isActive, disabled: updating || isActive || !canTransit }}
                      onPress={() => selectedOrder && handleStatusUpdate(selectedOrder, s)}
                      style={[
                        styles.statusChip,
                        isActive && { backgroundColor: STATUS_COLORS[s], borderColor: STATUS_COLORS[s] },
                        !canTransit && styles.statusChipDisabled,
                      ]}
                    >
                      {isActive && (
                        <Ionicons name="checkmark-circle" size={13} color="#fff" style={{ marginRight: 4 }} />
                      )}
                      <Text style={[styles.statusChipText, isActive && { color: "#fff" }]}>{formatStatus(s)}</Text>
                    </Pressable>
                  );
                })}
              </View>
              {updating && <ActivityIndicator size="small" color={PRIMARY} style={{ marginTop: 8 }} />}

              {/* Delivery address */}
              <Text style={[styles.detailSection, { marginTop: 20 }]}>Delivery Address</Text>
              {selectedOrder?.deliveryAddress && Object.keys(selectedOrder.deliveryAddress).length > 0 ? (
                <View style={styles.addressCard}>
                  {Object.entries(selectedOrder.deliveryAddress)
                    .filter(([, v]) => v)
                    .map(([k, v]) => (
                      <View key={k} style={styles.addressRow}>
                        <Text style={styles.addressLabel}>{formatAddressKey(k)}</Text>
                        <Text style={styles.addressValue}>{String(v)}</Text>
                      </View>
                    ))}
                </View>
              ) : (
                <Text style={styles.detailMuted}>No address saved.</Text>
              )}

              {/* Items */}
              <Text style={[styles.detailSection, { marginTop: 20 }]}>Items</Text>
              <View style={styles.itemsCard}>
                {(selectedOrder?.items ?? []).map((item, i) => (
                  <View key={i} style={[styles.itemRow, i > 0 && styles.itemRowBorder]}>
                    <Text style={styles.itemName} numberOfLines={2}>{item.title}</Text>
                    <Text style={styles.itemQty}>×{item.quantity}</Text>
                    <Text style={styles.itemPrice}>{formatRupees(item.price * item.quantity)}</Text>
                  </View>
                ))}
                <View style={styles.totalRow}>
                  <Text style={styles.totalLabel}>Total</Text>
                  <Text style={styles.totalValue}>{formatRupees(selectedOrder?.total ?? 0)}</Text>
                </View>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <AdminDrawer isOpen={drawerOpen} onClose={() => setDrawerOpen(false)} activeRoute="/admin/orders" />
    </View>
  );
}

const styles = StyleSheet.create({
  searchBar:  {
    flexDirection: "row", alignItems: "center", gap: 8,
    margin: 16, backgroundColor: "#fff", borderRadius: 12,
    paddingHorizontal: 14, paddingVertical: 10,
    borderWidth: 1, borderColor: colors.border,
  },
  searchInput: { flex: 1, fontSize: 14, color: colors.ink },
  filterRow:   {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 8,
    marginBottom: 4,
    marginTop: 4,
  },
  filterChip:  {
    height: 42,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 21,
    backgroundColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
  },
  filterText: { fontSize: 12, fontWeight: "700", color: "#374151", textTransform: "capitalize" },

  loadingBox:  { flex: 1, justifyContent: "center", alignItems: "center", gap: 12 },
  loadingText: { color: colors.muted, fontSize: 14 },
  list:        { paddingHorizontal: 16 },
  card: {
    flexDirection: "row", alignItems: "center", gap: 10,
    backgroundColor: "#fff", borderRadius: 12, padding: 14, marginBottom: 10,
    shadowColor: "#000", shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04, shadowRadius: 3, elevation: 2,
  },
  orderId:    { fontSize: 14, fontWeight: "700", color: colors.ink },
  orderMeta:  { fontSize: 12, color: colors.muted, marginTop: 2 },
  orderTotal: { fontSize: 14, fontWeight: "800", color: colors.ink, marginBottom: 4 },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  statusText:  { fontSize: 11, fontWeight: "700" },
  emptyBox:   { padding: 40, alignItems: "center", gap: 12 },
  emptyText:  { color: colors.subtle, fontSize: 14 },

  modalOverlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.4)" },
  detailSheet: {
    backgroundColor: "#fff",
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    maxHeight: "88%",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 20,
  },
  detailHeader: {
    flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between",
    padding: 20, paddingBottom: 14,
    borderBottomWidth: 1, borderBottomColor: colors.canvas,
  },
  detailTitle: { fontSize: 16, fontWeight: "800", color: colors.ink },
  detailDate:  { fontSize: 12, color: colors.muted, marginTop: 2 },
  closeBtn:    { padding: 4 },
  detailBody:  { padding: 20 },

  detailSection: {
    fontSize: 12, fontWeight: "700", color: colors.muted,
    textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 10,
  },
  detailMuted: { fontSize: 13, color: colors.subtle },

  statusActions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  statusChip: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14, paddingVertical: 8,
    borderRadius: 8, borderWidth: 1.5,
    borderColor: colors.border, backgroundColor: colors.primaryTint,
  },
  statusChipText:     { fontSize: 12, fontWeight: "700", color: "#374151" },
  statusChipDisabled: { opacity: 0.35 },

  addressCard: {
    backgroundColor: colors.primaryTint, borderRadius: 10,
    borderWidth: 1, borderColor: colors.border,
    paddingHorizontal: 14, paddingVertical: 8,
  },
  addressRow:   { flexDirection: "row", paddingVertical: 6, gap: 8 },
  addressLabel: { fontSize: 12, fontWeight: "700", color: colors.muted, width: 90 },
  addressValue: { flex: 1, fontSize: 13, color: colors.ink },

  itemsCard: {
    backgroundColor: colors.primaryTint, borderRadius: 10,
    borderWidth: 1, borderColor: colors.border,
    overflow: "hidden",
  },
  itemRow:       { flexDirection: "row", alignItems: "center", paddingHorizontal: 14, paddingVertical: 10 },
  itemRowBorder: { borderTopWidth: 1, borderTopColor: colors.canvas },
  itemName:      { flex: 1, fontSize: 13, color: colors.ink },
  itemQty:       { fontSize: 13, color: colors.muted, marginHorizontal: 8 },
  itemPrice:     { fontSize: 13, fontWeight: "700", color: colors.ink },
  totalRow:  {
    flexDirection: "row", justifyContent: "space-between",
    paddingHorizontal: 14, paddingVertical: 12,
    borderTopWidth: 2, borderTopColor: colors.border,
    backgroundColor: "#fff",
  },
  totalLabel: { fontSize: 14, fontWeight: "700", color: "#374151" },
  totalValue: { fontSize: 16, fontWeight: "900", color: colors.ink },
});
