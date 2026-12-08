import Ionicons from "@expo/vector-icons/Ionicons";
import { Image, type ImageContentFit } from "expo-image";
import { useState } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { colors } from "../brand";
import { normalizeProductImageUrl, productImageSource } from "../services/productPhotos";
import { API_BASE_URL } from "../utils/api";

const supplierHosts = new Set((process.env.EXPO_PUBLIC_APPROVED_MEDIA_HOSTS ?? "")
  .split(",").map((host) => host.trim().toLowerCase()).filter(Boolean));
const blockedHosts = /(^|\.)(blinkit\.com|grofers\.com|swiggy\.com|swiggy\.cloud|flipkart\.com|flixcart\.com|flikart\.com|zepto\.com|zepto\.co\.in|zeptonow\.com|zeptocdn\.com|bigbasket\.com|bbassets\.com|amazon\.[a-z.]+|ssl-images-amazon\.com|media-amazon\.com|jiomart\.com|jiomartjcp\.com|unsplash\.com)$/i;

export function approvedMediaUrl(rawUrl?: string) {
  const value = normalizeProductImageUrl(rawUrl);
  if (!value) return "";
  try {
    const url = new URL(value);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || blockedHosts.test(url.hostname)) return "";
    const firstPartyImage = /^\/uploads\/[^/]+$|^\/api\/products\/[^/]+\/photo\/[^/]+$/;
    if (url.origin === new URL(API_BASE_URL).origin && firstPartyImage.test(url.pathname)) return url.href;
    return url.protocol === "https:" && supplierHosts.has(url.hostname) ? url.href : "";
  } catch {
    return "";
  }
}

type Glyph = keyof typeof Ionicons.glyphMap;

export function categoryGlyph(category = ""): Glyph {
  const text = category.toLowerCase();
  if (/fruit|veg|produce/.test(text)) return "leaf-outline";
  if (/dairy|bakery|milk/.test(text)) return "egg-outline";
  if (/drink|beverage/.test(text)) return "water-outline";
  if (/health|medic|pharma/.test(text)) return "medkit-outline";
  if (/house|clean|home/.test(text)) return "home-outline";
  if (/beauty|personal/.test(text)) return "sparkles-outline";
  if (/pet/.test(text)) return "paw-outline";
  if (/electronic/.test(text)) return "headset-outline";
  if (/snack|sweet|food/.test(text)) return "restaurant-outline";
  return "cube-outline";
}

interface Props {
  uri?: string;
  alternatives?: readonly (string | undefined)[];
  updatedAt?: string | number | null;
  label?: string;
  category?: string;
  fallbackIcon?: Glyph;
  iconSize?: number;
  fit?: ImageContentFit;
  style?: StyleProp<ViewStyle>;
}

export function ProductImage({ uri, alternatives = [], updatedAt, label, category, fallbackIcon,
  iconSize = 26, fit = "contain", style }: Props) {
  const [failedKeys, setFailedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const source = [uri, ...alternatives].map(approvedMediaUrl).filter(Boolean)
    .map((url) => productImageSource(url, updatedAt ?? undefined))
    .find((photo) => !failedKeys.has(photo.cacheKey));

  return (
    <View style={[styles.frame, style]}>
      {source ? (
        <Image
          source={source}
          recyclingKey={source.cacheKey}
          style={StyleSheet.absoluteFill}
          contentFit={fit}
          cachePolicy={updatedAt == null ? "disk" : "none"}
          accessibilityLabel={label}
          accessible={Boolean(label)}
          onError={() => setFailedKeys((previous) => new Set([...previous, source.cacheKey]))}
        />
      ) : (
        <View style={[styles.placeholder, { width: iconSize * 1.9, height: iconSize * 1.9 }]}>
          <Ionicons name={fallbackIcon ?? categoryGlyph(category)} size={iconSize} color={colors.primary} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { width: "100%", height: "100%", alignItems: "center", justifyContent: "center", overflow: "hidden" },
  placeholder: { borderRadius: 12, backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center" },
});
