import { colors, layout, type } from "../../brand";
//  app/admin/dashboard.tsx
//
//  Admin dashboard - MongoDB FastAPI metrics + recent orders + low stock

import React, { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { router } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AdminHeader } from "../../components/admin/AdminHeader";
import { AdminDrawer } from "../../components/admin/AdminDrawer";
import { StatCard } from "../../components/admin/StatCard";
import { formatRupees } from "../../utils/currency";
import { ROUTES } from "../../utils/routes";
import { useAdminQuery } from "../../utils/useAdminQuery";
import { useStockRevision } from "../../services/productPhotos";

const BG = colors.canvas;

interface DashboardStats {
  totalUsers:     number;
  totalOrders:    number;
  deliveredRev:   number;
  availableItems: number;
  totalInventory: number;
  pendingOrders:  number;
}

interface RecentOrder {
  id:        string;
  total:     number;
  status:    string;
  createdAt: Date;
  city?:     string;
}

interface LowStockItem {
  id:    string;
  name:  string;
  stock: number;
  state: string;
}

const STATUS_COLORS: Record<string, string> = {
  confirmed: colors.primary,
  preparing: "#F59E0B",
  packed:    "#8B5CF6",
  outForDelivery: "#6366F1",
  delivered: "#10B981",
  cancelled: colors.danger,
};

export default function DashboardScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const stockRevision = useStockRevision();
  const { data, failed, loading, refreshing, reload } = useAdminQuery<{
    success: boolean;
    stats: DashboardStats;
    recentOrders: any[];
    lowStockItems: any[];
  }>("/api/orders/stats", stockRevision);
  const stats = data?.stats;
  const recentOrders: RecentOrder[] = (data?.recentOrders ?? []).map((order) => ({
    id: order.orderId || order.id || order._id,
    total: order.total || 0,
    status: order.status || "confirmed",
    createdAt: new Date(order.createdAt),
    city: order.deliveryAddress?.city,
  }));
  const lowStock: LowStockItem[] = (data?.lowStockItems ?? []).map((item) => ({
    id: item.id || item._id,
    name: item.title || item.name || "Unknown",
    stock: Number(item.stock ?? 0),
    state: item.stateName || item.state || "",
  }));

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" />
      <AdminHeader title="QuickCart Admin" onMenuPress={() => setDrawerOpen(true)} />

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void reload(true)} tintColor={colors.primary} />}
      >
        {failed && (
          <View style={styles.errorBanner}>
            <Ionicons name="warning-outline" size={16} color="#92400E" style={{ marginRight: 8 }} />
            <Text style={styles.errorBannerText} numberOfLines={2}>Could not load dashboard statistics.</Text>
            <Pressable onPress={() => void reload()} style={styles.retryBtn}>
              <Text style={styles.retryText}>Retry</Text>
            </Pressable>
          </View>
        )}
        <Text style={styles.pageTitle} accessibilityRole="header">Operations overview</Text>
        <View style={[styles.dashboard, width >= 920 && styles.dashboardWide]}>
          <View style={styles.metrics}>
            <Text style={styles.sectionTitle}>Store activity</Text>
            <View style={styles.statsGrid}>
              <StatCard
                icon="people-outline"
                label="Total Users"
                value={stats?.totalUsers ?? "—"}
                color={colors.primary}
                loading={loading}
                onPress={() => router.push({ pathname: "/admin/users", params: { dashboard: "users" } })}
              />
              <StatCard
                icon="receipt-outline"
                label="Total Orders"
                value={stats?.totalOrders ?? "—"}
                color={colors.primary}
                loading={loading}
                onPress={() => router.push({ pathname: "/admin/orders", params: { dashboard: "orders" } })}
              />
            </View>
            <View style={styles.statsGrid}>
              <StatCard
                icon="cash-outline"
                label="Revenue (Delivered)"
                value={stats ? formatRupees(stats.deliveredRev) : "—"}
                color={colors.primaryDark}
                loading={loading}
                onPress={() => router.push(ROUTES.adminRevenue)}
              />
              <StatCard
                icon="cube-outline"
                label="Available Items"
                value={stats?.availableItems ?? "—"}
                detail={stats ? `Total inventory: ${stats.totalInventory} units` : undefined}
                color={colors.accentInk}
                loading={loading}
                onPress={() => router.push({ pathname: "/admin/products", params: { dashboard: "available" } })}
              />
            </View>
            <View style={styles.statsGrid}>
              <StatCard
                icon="time-outline"
                label="Active Orders"
                value={stats?.pendingOrders ?? "—"}
                color={colors.danger}
                loading={loading}
                onPress={() => router.push({ pathname: "/admin/orders", params: { dashboard: "active" } })}
              />
            </View>
          </View>
          <View style={styles.activity}>
            <Text style={styles.sectionTitle}>Recent orders</Text>
            {loading ? (
              <ActivityIndicator color={colors.primary} style={{ marginTop: 16 }} />
            ) : !data ? null : recentOrders.length === 0 ? (
              <View style={styles.emptyBox}>
                <Ionicons name="receipt-outline" size={32} color={colors.border} />
                <Text style={styles.emptyText}>No orders yet.</Text>
              </View>
            ) : (
              recentOrders.map((order) => (
                <View key={order.id} style={styles.orderRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.orderId} numberOfLines={1}>#{order.id.slice(-8).toUpperCase()}</Text>
                    <Text style={styles.orderMeta}>
                      {order.createdAt.toLocaleDateString("en-IN")}
                      {order.city ? `  -  ${order.city}` : ""}
                    </Text>
                  </View>
                  <Text style={styles.orderTotal}>{formatRupees(order.total)}</Text>
                  <View style={[styles.statusBadge, { backgroundColor: (STATUS_COLORS[order.status] ?? colors.muted) + "22" }]}>
                    <Text style={[styles.statusText, { color: STATUS_COLORS[order.status] ?? colors.muted }]}>
                      {order.status}
                    </Text>
                  </View>
                </View>
              ))
            )}

            {lowStock.length > 0 && (
              <>
                <Text style={[styles.sectionTitle, { marginTop: 24 }]}>Low Stock Items</Text>
                {lowStock.map((item) => (
                  <View key={`${item.state}-${item.id}`} style={styles.lowStockRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.lowStockName}>{item.name}</Text>
                      <Text style={styles.lowStockState}>{item.state}</Text>
                    </View>
                    <View style={styles.stockBadge}>
                      <Text style={styles.stockBadgeText}>{item.stock} left</Text>
                    </View>
                  </View>
                ))}
              </>
            )}
          </View>
        </View>
      </ScrollView>

      <AdminDrawer isOpen={drawerOpen} onClose={() => setDrawerOpen(false)} activeRoute="/admin/dashboard" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen:  { flex: 1, backgroundColor: BG },
  content: { padding: 16, width: "100%", maxWidth: layout.storefrontWidth, alignSelf: "center" },
  pageTitle: { fontFamily: type.display, color: colors.ink, fontSize: 34, marginVertical: 12 },
  dashboard: { gap: 22 },
  dashboardWide: { flexDirection: "row", alignItems: "flex-start", gap: 24 },
  metrics: { flex: 1 },
  activity: { flex: 1.12 },

  sectionTitle: { fontSize: 21, fontFamily: type.display, color: colors.ink, marginBottom: 12 },
  statsGrid:    { flexDirection: "row", gap: 12, marginBottom: 12 },

  emptyBox:  { padding: 20, backgroundColor: "#fff", borderRadius: 12, alignItems: "center", gap: 8 },
  emptyText: { color: colors.subtle, fontSize: 14, marginTop: 4 },

  errorBanner: {
    flexDirection: "row", alignItems: "center",
    backgroundColor: "#FEF3C7", borderRadius: 10,
    paddingHorizontal: 14, paddingVertical: 10, marginBottom: 16,
    borderWidth: 1, borderColor: "#FCD34D",
  },
  errorBannerText: { flex: 1, fontSize: 13, color: "#92400E", fontWeight: "500" },
  retryBtn: { marginLeft: 8, backgroundColor: "#F59E0B", borderRadius: 6, paddingHorizontal: 10, paddingVertical: 5 },
  retryText: { fontSize: 12, fontWeight: "700", color: "#fff" },

  orderRow: {
    flexDirection: "row", alignItems: "center", gap: 10,
    backgroundColor: "#fff", borderRadius: 10, padding: 14, marginBottom: 8,
  },
  orderId:    { fontSize: 13, fontWeight: "700", color: colors.ink },
  orderMeta:  { fontSize: 12, color: colors.muted, marginTop: 2 },
  orderTotal: { fontSize: 14, fontWeight: "800", color: colors.ink, marginRight: 8 },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6 },
  statusText:  { fontSize: 11, fontWeight: "700", textTransform: "capitalize" },

  lowStockRow: {
    flexDirection: "row", alignItems: "center",
    backgroundColor: "#fff", borderRadius: 10, padding: 14, marginBottom: 8,
  },
  lowStockName:  { fontSize: 14, fontWeight: "600", color: colors.ink },
  lowStockState: { fontSize: 12, color: colors.muted, marginTop: 2 },
  stockBadge:     { backgroundColor: "#FEF2F2", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6 },
  stockBadgeText: { fontSize: 12, fontWeight: "700", color: colors.danger },
});
