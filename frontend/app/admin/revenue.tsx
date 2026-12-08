import { colors } from "../../brand";
import { router } from "expo-router";
import { ActivityIndicator, FlatList, RefreshControl, StatusBar, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AdminHeader } from "../../components/admin/AdminHeader";
import { AdminLoadError } from "../../components/admin/AdminLoadError";
import { formatRupees } from "../../utils/currency";
import { ROUTES } from "../../utils/routes";
import { useAdminQuery } from "../../utils/useAdminQuery";

interface RevenueResponse {
  success: boolean;
  totalRevenue: number;
  orders: { orderId: string; customerName?: string | null; deliveredAt?: string | null; total: number }[];
}

const PRIMARY = colors.primary;

function deliveryDate(value?: string | null) {
  if (!value) return "Delivery date unavailable";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Delivery date unavailable";
  return `Delivered ${date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}`;
}

export default function RevenueScreen() {
  const insets = useSafeAreaInsets();
  const { data, failed, loading, refreshing, reload } = useAdminQuery<RevenueResponse>("/api/orders/stats/revenue");

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" />
      <AdminHeader title="Revenue Details" onBack={() => router.dismissTo(ROUTES.adminDashboard)} />
      {failed && <AdminLoadError message="Could not load delivered revenue." onRetry={() => void reload()} />}
      {loading ? (
        <ActivityIndicator style={styles.loading} size="large" color={PRIMARY} />
      ) : (
        <FlatList
          data={data?.orders ?? []}
          keyExtractor={(order) => order.orderId}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 24 }]}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void reload(true)} tintColor={PRIMARY} />}
          ListHeaderComponent={data ? (
            <View style={styles.summary}>
              <Text style={styles.label}>Total delivered revenue</Text>
              <Text style={styles.revenue}>{formatRupees(data.totalRevenue)}</Text>
            </View>
          ) : undefined}
          ListEmptyComponent={data ? <Text style={styles.empty}>No delivered orders yet.</Text> : undefined}
          renderItem={({ item }) => (
            <View style={styles.order}>
              <View style={styles.details}>
                <Text style={styles.orderId} selectable>#{item.orderId}</Text>
                <Text style={styles.customer}>{item.customerName || "Customer unavailable"}</Text>
                <Text style={styles.label}>{deliveryDate(item.deliveredAt)}</Text>
              </View>
              <Text style={styles.amount}>{formatRupees(item.total)}</Text>
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  loading: { flex: 1 },
  list: { padding: 16 },
  summary: { backgroundColor: "#fff", borderRadius: 12, padding: 16, marginBottom: 16, gap: 6 },
  revenue: { color: PRIMARY, fontSize: 26, fontWeight: "800" },
  label: { color: "#4B5563", fontSize: 13 },
  order: {
    flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: "#fff",
    borderRadius: 12, padding: 14, marginBottom: 10,
  },
  details: { flex: 1, gap: 3 },
  orderId: { color: colors.ink, fontSize: 14, fontWeight: "800" },
  customer: { color: "#374151", fontSize: 14 },
  amount: { color: colors.ink, fontSize: 15, fontWeight: "800", flexShrink: 1 },
  empty: { color: "#4B5563", textAlign: "center", marginTop: 24 },
});
