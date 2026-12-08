import { colors, type } from "../../brand";
import { Wordmark } from "../Wordmark";
import { ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";

interface AuthCardProps {
  title: string;
  subtitle: string;
  children: ReactNode;
  /** Allow internal scroll – use for forms with many fields (e.g. signup) */
  scrollable?: boolean;
}

export function AuthCard({ title, subtitle, children, scrollable = false }: AuthCardProps) {
  const { width } = useWindowDimensions();
  const isWide = width >= 720;

  const innerContent = (
    <View style={[styles.inner, isWide && styles.innerWide]}>
      {/* Brand panel */}
      <View style={[styles.brandPanel, isWide && styles.brandPanelWide]}>
        <Wordmark size={isWide ? 58 : 44} />
        {isWide ? <View style={styles.brandRule} /> : null}
      </View>

      {/* Form panel */}
      <View style={[styles.panel, isWide && styles.panelWide]}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.subtitle}>{subtitle}</Text>
        {children}
      </View>
    </View>
  );

  return (
    <View style={styles.screen}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.keyboard}
        keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 20}
      >
        {scrollable ? (
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            automaticallyAdjustKeyboardInsets={true}
          >
            {innerContent}
            <View style={styles.keyboardSpacer} />
          </ScrollView>
        ) : (
          <View style={styles.staticContent}>
            {innerContent}
          </View>
        )}
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  keyboard: {
    flex: 1,
  },
  staticContent: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  inner: {
    gap: 24,
  },
  innerWide: {
    flexDirection: "row",
    maxWidth: 960,
    width: "100%",
    alignSelf: "center",
    alignItems: "center",
    gap: 44,
    paddingHorizontal: 28,
  },
  brandPanel: {
    alignItems: "center",
  },
  brandPanelWide: {
    flex: 1,
    alignItems: "flex-start",
    maxWidth: 420,
  },
  brandRule: {
    width: 54,
    height: 3,
    marginTop: 20,
    backgroundColor: colors.accentInk,
  },
  panel: {
    width: "100%",
    maxWidth: 440,
    alignSelf: "center",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "#FFFFFF",
    padding: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 12,
    elevation: 4,
  },
  panelWide: {
    flex: 1,
  },
  title: {
    color: colors.ink,
    fontFamily: type.display,
    fontSize: 30,
    marginBottom: 4,
    letterSpacing: -0.5,
  },
  subtitle: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 18,
  },
  keyboardSpacer: {
    height: 40,
  },
});
