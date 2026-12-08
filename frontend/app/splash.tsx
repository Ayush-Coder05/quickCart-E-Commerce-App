import Ionicons from "@expo/vector-icons/Ionicons";
import { StatusBar } from "expo-status-bar";
import { router } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, layout, type } from "../brand";
import { Wordmark } from "../components/Wordmark";
import { ROUTES } from "../utils/routes";

export default function SplashScreen() {
  const insets = useSafeAreaInsets();

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}
    >
      <StatusBar style="light" />
      <View style={styles.panel}>
        <Wordmark size={58} light />
        <View style={styles.rule} />
        <Text style={styles.title} accessibilityRole="header">Stock up for the days ahead.</Text>
        <Text style={styles.description}>Browse groceries and household essentials available in your area.</Text>
        <View style={styles.actions}>
          <Pressable accessibilityRole="button" onPress={() => router.push(ROUTES.signup)} style={styles.primary}>
            <Text style={styles.primaryText}>Create an account</Text>
            <Ionicons name="arrow-forward" size={20} color={colors.ink} />
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => router.push(ROUTES.login)} style={styles.secondary}>
            <Text style={styles.secondaryText}>Sign in</Text>
          </Pressable>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.primaryDark },
  content: { flexGrow: 1, justifyContent: "center", paddingHorizontal: 24 },
  panel: { maxWidth: layout.formWidth, width: "100%", alignSelf: "center", paddingVertical: 24 },
  rule: { width: 52, height: 3, marginTop: 36, marginBottom: 22, backgroundColor: colors.accent },
  title: { fontFamily: type.display, color: colors.canvas, fontSize: 42, lineHeight: 49 },
  description: { maxWidth: 345, color: colors.primarySoft, fontSize: 16, lineHeight: 25, marginTop: 12 },
  actions: { marginTop: 36, gap: 10, maxWidth: 350 },
  primary: { paddingHorizontal: 18, flexDirection: "row", gap: 12, justifyContent: "space-between", alignItems: "center", minHeight: 54, borderRadius: 12, backgroundColor: colors.accent },
  primaryText: { fontSize: 16, fontWeight: "700", color: colors.ink, flexShrink: 1 },
  secondary: { minHeight: 48, alignItems: "center", justifyContent: "center" },
  secondaryText: { color: colors.canvas, fontSize: 15, fontWeight: "700" },
});
