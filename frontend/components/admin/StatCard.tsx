import { colors } from "../../brand";
// components/admin/StatCard.tsx
//
// Dashboard stat card with color accent, icon, and auto-sizing value.

import React from "react";
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

interface Props {
  icon:     keyof typeof Ionicons.glyphMap;
  label:    string;
  value:    string | number;
  color?:   string;
  loading?: boolean;
  detail?: string;
  onPress:  () => void;
}

export function StatCard({ icon, label, value, color = colors.primary, loading, detail, onPress }: Props) {
  return (
    <TouchableOpacity
      activeOpacity={0.78}
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${loading ? "loading" : value}`}
      onPress={onPress}
      style={[styles.card, { borderTopColor: color }]}
    >
      <View style={styles.iconRow}>
        <View style={[styles.iconBox, { backgroundColor: color + "18" }]}>
          <Ionicons name={icon} size={20} color={color} />
        </View>
        <Ionicons name="chevron-forward" size={16} color={color} />
      </View>
      {loading ? (
        <ActivityIndicator size="small" color={color} style={{ marginTop: 10, marginBottom: 6 }} />
      ) : (
        <Text
          style={[styles.value, { color }]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.6}
        >
          {value}
        </Text>
      )}
      <Text style={styles.label} numberOfLines={2}>{label}</Text>
      {detail && <Text style={styles.detail}>{detail}</Text>}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    flex:             1,
    minWidth:         0,
    backgroundColor:  "#fff",
    borderRadius:     14,
    padding:          12,
    borderTopWidth:   3,
    alignItems:       "flex-start",
    shadowColor:      "#000",
    shadowOffset:     { width: 0, height: 2 },
    shadowOpacity:    0.06,
    shadowRadius:     6,
    elevation:        3,
  },
  iconRow: {
    alignSelf: "stretch",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  iconBox:  {
    width:          38,
    height:         38,
    borderRadius:   10,
    alignItems:     "center",
    justifyContent: "center",
  },
  value: {
    maxWidth: "100%",
    fontSize:    22,
    fontWeight:  "900",
    marginBottom: 4,
  },
  label: {
    fontSize:        11,
    color:           colors.muted,
    fontWeight:      "600",
    textTransform:   "uppercase",
    letterSpacing:   0.4,
    lineHeight:      15,
  },
  detail: { color: colors.muted, fontSize: 11, marginTop: 4 },
});

