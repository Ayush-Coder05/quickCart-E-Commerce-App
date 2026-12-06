import { Pressable, StyleSheet, Text, View } from "react-native";

export function AdminLoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <View style={styles.banner}>
      <Text accessibilityRole="alert" style={styles.message}>{message}</Text>
      <Pressable accessibilityRole="button" onPress={onRetry} style={styles.button}>
        <Text style={styles.buttonText}>Retry</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: "row", alignItems: "center", gap: 12, margin: 16,
    padding: 12, borderRadius: 10, backgroundColor: "#FEF3C7",
  },
  message: { flex: 1, color: "#92400E", fontSize: 13 },
  button: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: "#92400E" },
  buttonText: { color: "#fff", fontWeight: "700" },
});
