import { Platform } from "react-native";

export const colors = {
  primary: "#284B58",
  primaryDark: "#172F39",
  primarySoft: "#DBE9EA",
  primaryTint: "#EFF5F4",
  canvas: "#F6F2EA",
  surface: "#FFFFFF",
  border: "#DDD7CB",
  ink: "#20343C",
  muted: "#53646A",
  subtle: "#75838A",
  accent: "#F1B79F",
  accentInk: "#813F2E",
  danger: "#A32F42",
} as const;

export const type = {
  display: Platform.select({ ios: "Georgia", android: "serif", web: "Georgia, serif" }),
};

export const layout = { storefrontWidth: 1120, formWidth: 720, radius: 18 } as const;
