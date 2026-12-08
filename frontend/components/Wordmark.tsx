import { Image, StyleSheet, Text, View } from "react-native";
import { colors, type } from "../brand";

const mark = require("../assets/images/quickcart-app-icon.png");

export function Wordmark({ size = 38, light = false }: { size?: number; light?: boolean }) {
  return (
    <View style={styles.row}>
      <Image source={mark} style={{ width: size, height: size, borderRadius: size * 0.24 }} accessible={false} />
      <Text style={[styles.name, { color: light ? colors.surface : colors.ink, fontSize: size * 0.68 }]}>
        QuickCart
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10, flexShrink: 1 },
  name: { fontFamily: type.display, letterSpacing: -0.8, flexShrink: 1 },
});
