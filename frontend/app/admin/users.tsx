import { colors } from "../../brand";
// app/admin/users.tsx
//
// Admin Users CRUD via MongoDB FastAPI backend (/api/users)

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
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "../../utils/api";
import { ROUTES } from "../../utils/routes";
import { useAdminQuery } from "../../utils/useAdminQuery";
import { AdminHeader } from "../../components/admin/AdminHeader";
import { AdminLoadError } from "../../components/admin/AdminLoadError";
import { AdminDrawer } from "../../components/admin/AdminDrawer";
import { CrudModal, FieldDef } from "../../components/admin/CrudModal";

const PRIMARY = colors.primary;
const BG      = colors.canvas;

interface AppUser {
  id:        string;
  fullName:  string;
  email:     string;
  mobile:    string;
  role:      string;
  createdAt?: any;
}

const FIELDS: FieldDef[] = [
  { key: "fullName", label: "Full Name", type: "text", placeholder: "e.g. John Doe",          required: true },
  { key: "email",    label: "Email",     type: "text", placeholder: "e.g. john@example.com",  required: true },
  { key: "mobile",   label: "Mobile",    type: "text", placeholder: "e.g. 9876543210" },
  {
    key: "role", label: "Role", type: "select", required: true,
    options: [
      { label: "Customer", value: "customer" },
      { label: "Admin",    value: "admin" },
    ],
  },
];

export default function UsersScreen() {
  const insets = useSafeAreaInsets();
  const { dashboard } = useLocalSearchParams<{ dashboard?: string }>();
  const fromDashboard = dashboard === "users";
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [search,     setSearch]     = useState("");
  const [modalOpen,  setModalOpen]  = useState(false);
  const [editItem,   setEditItem]   = useState<AppUser | null>(null);
  const [saving,     setSaving]     = useState(false);

  const endpoint = fromDashboard ? "/api/orders/stats/users" : "/api/users";
  const { data, failed, loading, refreshing, reload: fetchUsers } = useAdminQuery<{
    success: boolean; users: any[];
  }>(endpoint);
  const users = useMemo<AppUser[]>(() => (data?.users ?? []).map((user) => ({
    id: user.id || user._id,
    fullName: user.fullName || user.name || "",
    email: user.email || "",
    mobile: user.mobile || "",
    role: user.role || "customer",
    createdAt: user.createdAt,
  })), [data]);
  const query = search.trim().toLowerCase();
  const filtered = query ? users.filter((user) => (
    user.fullName.toLowerCase().includes(query) || user.email.toLowerCase().includes(query) ||
    user.mobile.toLowerCase().includes(query)
  )) : users;

  const handleSave = async (data: Record<string, unknown>) => {
    try {
      setSaving(true);
      const payload = {
        fullName: String(data.fullName ?? "").trim(),
        email:    String(data.email    ?? "").trim().toLowerCase(),
        mobile:   String(data.mobile   ?? "").trim(),
        role:     String(data.role     ?? "customer"),
      };

      if (editItem) {
        await api.put(`/api/users/${editItem.id}`, payload);
      } else {
        await api.post("/api/users", { ...payload, password: "ChangeMe123!" });
      }

      setModalOpen(false);
      await fetchUsers();
      Alert.alert(
        editItem ? "User Updated" : "User Added",
        editItem ? "User updated successfully." : "User created successfully with default temporary password."
      );
    } catch (err: any) {
      Alert.alert("Error", err.message || "Could not save user.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (user: AppUser) => {
    Alert.alert("Delete User", `Delete "${user.fullName || user.email}"?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete", style: "destructive",
        onPress: async () => {
          try {
            await api.delete(`/api/users/${user.id}`);
            await fetchUsers();
            Alert.alert("Success", "User deleted successfully.");
          } catch (err: any) {
            Alert.alert("Error", err.message || "Could not delete user.");
          }
        },
      },
    ]);
  };

  const renderItem = ({ item }: { item: AppUser }) => (
    <View style={styles.card}>
      <View style={[styles.avatar, { backgroundColor: item.role === "admin" ? "#EDE7F6" : "#E0F2FE" }]}>
        <Ionicons
          name={item.role === "admin" ? "shield-checkmark" : "person"}
          size={20}
          color={item.role === "admin" ? PRIMARY : "#0369A1"}
        />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.name}>{item.fullName || "—"}</Text>
        <Text style={styles.email} numberOfLines={1}>{item.email || "—"}</Text>
        {item.mobile ? <Text style={styles.mobile}>{item.mobile}</Text> : null}
      </View>
      <View style={[styles.roleBadge, { backgroundColor: item.role === "admin" ? "#EDE7F6" : colors.canvas }]}>
        <Text style={[styles.roleText, { color: item.role === "admin" ? PRIMARY : "#374151" }]}>
          {item.role || "customer"}
        </Text>
      </View>
      <Pressable onPress={() => { setEditItem(item); setModalOpen(true); }} style={styles.actionBtn} hitSlop={4}>
        <Ionicons name="create-outline" size={18} color={PRIMARY} />
      </Pressable>
      <Pressable onPress={() => handleDelete(item)} style={styles.actionBtn} hitSlop={4}>
        <Ionicons name="trash-outline" size={18} color={colors.danger} />
      </Pressable>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: BG }}>
      <StatusBar barStyle="light-content" />
      <AdminHeader
        title={fromDashboard ? "Total Users" : "Users"}
        onBack={fromDashboard ? () => router.dismissTo(ROUTES.adminDashboard) : undefined}
        onMenuPress={() => setDrawerOpen(true)}
      />

      {failed && <AdminLoadError message="Could not load users." onRetry={() => void fetchUsers()} />}

      {/* Search */}
      <View style={styles.searchBar}>
        <Ionicons name="search-outline" size={18} color={colors.subtle} />
        <TextInput
          style={styles.searchInput}
          value={search}
          onChangeText={setSearch}
          placeholder="Search by name or email..."
          placeholderTextColor={colors.subtle}
        />
        {search ? (
          <Pressable onPress={() => setSearch("")}>
            <Ionicons name="close-circle" size={18} color={colors.subtle} />
          </Pressable>
        ) : null}
      </View>

      {loading ? (
        <View style={styles.loadingBox}>
          <ActivityIndicator size="large" color={PRIMARY} />
          <Text style={styles.loadingText}>Loading users…</Text>
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(i) => i.id}
          renderItem={renderItem}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 80 }]}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => fetchUsers(true)} tintColor={PRIMARY} />}
          removeClippedSubviews
          windowSize={10}
          ListEmptyComponent={data ? (
            <View style={styles.emptyBox}>
              <Ionicons name="people-outline" size={40} color={colors.border} />
              <Text style={styles.emptyText}>
                {search ? "No users match your search." : "No users found."}
              </Text>
            </View>
          ) : undefined}
        />
      )}

      <Pressable
        onPress={() => { setEditItem(null); setModalOpen(true); }}
        style={[styles.fab, { bottom: insets.bottom + 20 }]}
      >
        <Ionicons name="add" size={28} color="#fff" />
      </Pressable>

      <CrudModal
        visible={modalOpen}
        title={editItem ? "Edit User" : "Add User"}
        fields={FIELDS}
        initial={(editItem ?? { role: "customer" }) as Record<string, unknown>}
        saving={saving}
        onSave={handleSave}
        onCancel={() => setModalOpen(false)}
      />

      <AdminDrawer isOpen={drawerOpen} onClose={() => setDrawerOpen(false)} activeRoute="/admin/users" />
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
  loadingBox:  { flex: 1, justifyContent: "center", alignItems: "center", gap: 12 },
  loadingText: { color: colors.muted, fontSize: 14 },
  list:        { paddingHorizontal: 16 },
  card: {
    flexDirection: "row", alignItems: "center", gap: 12,
    backgroundColor: "#fff", borderRadius: 12, padding: 14, marginBottom: 10,
    shadowColor: "#000", shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04, shadowRadius: 3, elevation: 2,
  },
  avatar:    { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  name:      { fontSize: 14, fontWeight: "700", color: colors.ink },
  email:     { fontSize: 12, color: colors.muted, marginTop: 2 },
  mobile:    { fontSize: 12, color: colors.subtle, marginTop: 1 },
  roleBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  roleText:  { fontSize: 11, fontWeight: "700", textTransform: "capitalize" },
  actionBtn: { padding: 8 },
  emptyBox:  { padding: 40, alignItems: "center", gap: 12 },
  emptyText: { color: colors.subtle, fontSize: 14, textAlign: "center" },
  fab: {
    position: "absolute", right: 20,
    width: 56, height: 56, borderRadius: 28,
    backgroundColor: PRIMARY, alignItems: "center", justifyContent: "center",
    shadowColor: "#000", shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2, shadowRadius: 8, elevation: 8,
  },
});
