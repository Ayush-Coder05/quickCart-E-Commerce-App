import { colors } from "../../brand";
// ─────────────────────────────────────────────────────────────────────────────
//  components/admin/CrudModal.tsx
//
//  Generic add/edit modal used by Categories, Products, Cities screens.
//  Renders a set of field configs passed via `fields` prop, handles state,
//  validation, and calls onSave with the form data on submit.
//
//  Supports text, number, multiline, boolean, select, and direct "image" edit!
// ─────────────────────────────────────────────────────────────────────────────

import React, { useEffect, useRef, useState } from "react";
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { Image } from "expo-image";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as ImagePicker from "expo-image-picker";
import { approvedMediaUrl, ProductImage } from "../ProductImage";

const PRIMARY   = colors.primary;
const ERROR_COL = colors.danger;

export type FieldType = "text" | "number" | "multiline" | "boolean" | "select" | "image";

export interface FieldDef {
  key:          string;
  label:        string;
  type:         FieldType;
  placeholder?: string;
  required?:    boolean;
  options?:     { label: string; value: string }[];  // for select
  keyboardType?: "default" | "numeric" | "phone-pad" | "email-address";
  renderAfter?: (form: Record<string, unknown>) => React.ReactNode;
}

interface Props {
  visible:  boolean;
  title:    string | ((form: Record<string, unknown>) => string);
  fields:   FieldDef[];
  initial?: Record<string, unknown>;
  saving:   boolean;
  submitError?: string;
  renderSummary?: (form: Record<string, unknown>) => React.ReactNode;
  canSave?: (form: Record<string, unknown>) => boolean;
  saveLabel?: string;
  onSave:   (data: Record<string, unknown>) => Promise<void>;
  onCancel: () => void;
}

type ImageFieldValue = string | ImagePicker.ImagePickerAsset;

const PHOTO_OPTIONS: ImagePicker.ImagePickerOptions = {
  mediaTypes: ["images"],
  allowsEditing: true,
  aspect: [4, 3],
  quality: 0.8,
  base64: Platform.OS !== "web",
};

// ── Direct Image Editor Component ──────────────────────────────────────────────
function ImageFieldEditor({
  value,
  onChange,
  label,
  required,
  error,
  disabled,
}: {
  value: ImageFieldValue;
  onChange: (val: ImageFieldValue) => void;
  label: string;
  required?: boolean;
  error?: string;
  disabled: boolean;
}) {
  const [showUrlInput, setShowUrlInput] = useState(false);
  const displayUri = typeof value === "string" ? approvedMediaUrl(value) : value.uri;

  const pickPhoto = async (fromCamera: boolean) => {
    try {
      if (fromCamera && Platform.OS !== "web") {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          Alert.alert("Permission Required", "Camera permission is required to take photos.");
          return;
        }
      }

      const result = fromCamera
        ? await ImagePicker.launchCameraAsync(PHOTO_OPTIONS)
        : await ImagePicker.launchImageLibraryAsync(PHOTO_OPTIONS);
      if (!result.canceled && result.assets[0]) {
        onChange(result.assets[0]);
        setShowUrlInput(false);
      }
    } catch (err) {
      Alert.alert("Could not select photo", err instanceof Error ? err.message : "Try selecting the photo again.");
    }
  };

  const handleTakePhoto = () => void pickPhoto(true);
  const handlePickFromGallery = () => void pickPhoto(false);

  const promptPickerOptions = () => {
    if (Platform.OS === "web") {
      handlePickFromGallery();
    } else if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: ["Cancel", "Take Photo", "Choose from Gallery", ...(displayUri ? ["Remove Photo"] : [])],
          destructiveButtonIndex: displayUri ? 3 : undefined,
          cancelButtonIndex: 0,
        },
        (buttonIndex) => {
          if (buttonIndex === 1) handleTakePhoto();
          else if (buttonIndex === 2) handlePickFromGallery();
          else if (buttonIndex === 3) onChange("");
        }
      );
    } else {
      Alert.alert(
        "Edit Product Image",
        "Choose an option to update the image",
        [
          { text: "Take Photo", onPress: handleTakePhoto },
          { text: "Choose from Gallery", onPress: handlePickFromGallery },
          { text: "Cancel", style: "cancel" as const },
        ]
      );
    }
  };

  return (
    <View style={styles.imageEditSection}>
      <Text style={styles.fieldLabel}>
        {label}{required ? " *" : ""}
      </Text>

      <Pressable
        onPress={promptPickerOptions}
        disabled={disabled}
        style={({ pressed }) => [
          styles.imageCard,
          error ? styles.inputError : null,
          pressed && { opacity: 0.88 },
        ]}
      >
        {displayUri ? (
          <View style={styles.imagePreviewContainer}>
            {typeof value === "string" ? (
              <ProductImage uri={displayUri} />
            ) : (
              <Image key={displayUri} source={{ uri: displayUri }} style={styles.imagePreview} contentFit="contain" cachePolicy="none" />
            )}
            {disabled && (
              <View style={styles.uploadingOverlay}>
                <ActivityIndicator size="large" color="#fff" />
                <Text style={styles.uploadingText}>Saving photo...</Text>
              </View>
            )}
            <View style={styles.editBadge}>
              <Ionicons name="camera" size={15} color="#fff" />
              <Text style={styles.editBadgeText}>Change Photo</Text>
            </View>
          </View>
        ) : (
          <View style={styles.placeholderContainer}>
            <View style={styles.placeholderIconCircle}>
              <Ionicons name="camera-outline" size={30} color={PRIMARY} />
            </View>
            <Text style={styles.placeholderTitle}>Add a product photo</Text>
            <Text style={styles.placeholderSub}>Use a photo you took or have permission to publish.</Text>
          </View>
        )}
      </Pressable>

      {/* Action Buttons underneath preview */}
      <View style={styles.imageActionRow}>
        <Pressable
          onPress={handleTakePhoto}
          style={styles.actionBtn}
          disabled={disabled}
        >
          <Ionicons name="camera" size={17} color={PRIMARY} />
          <Text style={styles.actionBtnText}>Take Photo</Text>
        </Pressable>

        <Pressable
          onPress={handlePickFromGallery}
          style={styles.actionBtn}
          disabled={disabled}
        >
          <Ionicons name="images" size={17} color={PRIMARY} />
          <Text style={styles.actionBtnText}>Gallery</Text>
        </Pressable>

        {value ? (
          <Pressable
            onPress={() => onChange("")}
            style={[styles.actionBtn, styles.actionBtnDanger]}
            disabled={disabled}
          >
            <Ionicons name="trash-outline" size={17} color={ERROR_COL} />
            <Text style={[styles.actionBtnText, { color: ERROR_COL }]}>Remove</Text>
          </Pressable>
        ) : null}
      </View>

      {/* Optional fallback link to paste URL */}
      <Pressable
        onPress={() => setShowUrlInput(!showUrlInput)}
        disabled={disabled}
        style={styles.urlToggleBtn}
      >
        <Ionicons name={showUrlInput ? "chevron-up" : "link-outline"} size={13} color={colors.muted} />
        <Text style={styles.urlToggleText}>
          {showUrlInput ? "Hide image link" : "Add approved supplier image link"}
        </Text>
      </Pressable>

      {showUrlInput && (
        <View style={styles.urlInputBox}>
          <TextInput
            style={styles.input}
            value={typeof value === "string" ? value : ""}
            onChangeText={onChange}
            editable={!disabled}
            placeholder="https://example.com/product.jpg"
            placeholderTextColor={colors.subtle}
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>
      )}

      {typeof value === "string" && value.trim() && !displayUri
        ? <Text style={styles.placeholderSub}>This link is hidden on the storefront. Upload an authorized photo or use an approved supplier host.</Text>
        : null}
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
    </View>
  );
}

// ── CrudModal ──────────────────────────────────────────────────────────────────
export function CrudModal({
  visible,
  title,
  fields,
  initial,
  saving,
  submitError,
  renderSummary,
  canSave,
  saveLabel = "Save",
  onSave,
  onCancel,
}: Props) {
  const [form,   setForm]   = useState<Record<string, unknown>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const wasVisible = useRef(false);
  const saveInProgress = useRef(false);
  const busy = saving || submitting;
  const saveDisabled = busy || (canSave ? !canSave(form) : false);

  useEffect(() => {
    const opening = visible && !wasVisible.current;
    wasVisible.current = visible;
    if (opening) {
      const defaults: Record<string, unknown> = {};
      fields.forEach((f) => {
        if (f.type === "select" && f.options?.length) {
          defaults[f.key] = initial?.[f.key] ?? f.options[0].value;
        } else {
          defaults[f.key] = initial?.[f.key] ?? (f.type === "boolean" ? false : f.type === "number" ? "" : "");
        }
      });
      setForm(defaults);
      setErrors({});
    }
  }, [visible, initial, fields]);

  const set = (key: string, value: unknown) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: "" }));
  };

  const validate = (): boolean => {
    const next: Record<string, string> = {};
    let valid = true;
    fields.forEach((f) => {
      if (f.required) {
        const val = form[f.key];
        if (val === undefined || val === null || String(val).trim() === "") {
          next[f.key] = `${f.label} is required.`;
          valid = false;
        }
      }
    });
    setErrors(next);
    return valid;
  };

  const handleSave = async () => {
    if (saveInProgress.current || saveDisabled || !validate()) return;
    saveInProgress.current = true;
    setSubmitting(true);
    try {
      await onSave({ ...form });
    } finally {
      saveInProgress.current = false;
      setSubmitting(false);
    }
  };

  const handleCancel = () => {
    if (!saveInProgress.current && !saving) onCancel();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={handleCancel}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.overlay}
      >
        <Pressable style={styles.overlayBg} onPress={handleCancel} />
        <View style={styles.sheet}>
          {/* Header */}
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>{typeof title === "function" ? title(form) : title}</Text>
            <Pressable onPress={handleCancel} disabled={busy} style={styles.closeBtn}>
              <Ionicons name="close" size={22} color="#374151" />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            {renderSummary?.(form)}
            {fields.map((f) => (
              <View key={f.key} style={styles.fieldGroup}>
                {f.type === "image" ? (
                  <ImageFieldEditor
                    label={f.label}
                    required={f.required}
                    value={(form[f.key] ?? "") as ImageFieldValue}
                    onChange={(newVal) => set(f.key, newVal)}
                    error={errors[f.key]}
                    disabled={busy}
                  />
                ) : f.type === "boolean" ? (
                  <>
                    <Text style={styles.fieldLabel}>
                      {f.label}{f.required ? " *" : ""}
                    </Text>
                    <View style={styles.switchRow}>
                      <Text style={styles.switchLabel}>{form[f.key] ? "Yes" : "No"}</Text>
                      <Switch
                        value={Boolean(form[f.key])}
                        disabled={busy}
                        onValueChange={(v) => set(f.key, v)}
                        trackColor={{ false: colors.border, true: PRIMARY }}
                        thumbColor="#fff"
                      />
                    </View>
                  </>
                ) : f.type === "select" && f.options ? (
                  <>
                    <Text style={styles.fieldLabel}>
                      {f.label}{f.required ? " *" : ""}
                    </Text>
                    <View style={styles.selectRow}>
                      {f.options.map((opt) => (
                        <Pressable
                          key={opt.value}
                          accessibilityRole="button"
                          accessibilityState={{ selected: form[f.key] === opt.value }}
                          onPress={() => set(f.key, opt.value)}
                          disabled={busy}
                          style={[
                            styles.selectChip,
                            form[f.key] === opt.value && styles.selectChipActive,
                          ]}
                        >
                          <Text style={[styles.selectChipText, form[f.key] === opt.value && styles.selectChipTextActive]}>
                            {opt.label}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </>
                ) : (
                  <>
                    <Text style={styles.fieldLabel}>
                      {f.label}{f.required ? " *" : ""}
                    </Text>
                    <TextInput
                      accessibilityLabel={f.label}
                      style={[
                        styles.input,
                        f.type === "multiline" && styles.inputMulti,
                        errors[f.key]           && styles.inputError,
                      ]}
                      value={String(form[f.key] ?? "")}
                      onChangeText={(v) => set(f.key, v)}
                      editable={!busy}
                      placeholder={f.placeholder}
                      placeholderTextColor={colors.subtle}
                      keyboardType={f.keyboardType ?? (f.type === "number" ? "numeric" : "default")}
                      multiline={f.type === "multiline"}
                      numberOfLines={f.type === "multiline" ? 4 : 1}
                      textAlignVertical={f.type === "multiline" ? "top" : "center"}
                    />
                  </>
                )}

                {f.type !== "image" && errors[f.key] ? (
                  <Text style={styles.errorText}>{errors[f.key]}</Text>
                ) : null}
                {f.renderAfter?.(form)}
              </View>
            ))}
          </ScrollView>

          {/* Footer */}
          {submitError ? (
            <Text accessibilityRole="alert" style={[styles.errorText, { marginHorizontal: 16, marginTop: 8 }]}>
              {submitError}
            </Text>
          ) : null}
          <View style={styles.footer}>
            <Pressable onPress={handleCancel} disabled={busy} style={styles.cancelBtn}>
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={handleSave} disabled={saveDisabled}
              style={[styles.saveBtn, saveDisabled && { opacity: 0.6 }]}>
              {busy
                ? <ActivityIndicator size="small" color="#fff" />
                : <Text style={styles.saveText}>{saveLabel}</Text>}
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay:   { flex: 1, justifyContent: "flex-end" },
  overlayBg: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(0,0,0,0.45)" },
  sheet: {
    backgroundColor: "#fff", borderTopLeftRadius: 20, borderTopRightRadius: 20,
    maxHeight: "90%", shadowColor: "#000",
    shadowOffset: { width: 0, height: -4 }, shadowOpacity: 0.12, shadowRadius: 16, elevation: 20,
  },
  sheetHeader: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    padding: 20, borderBottomWidth: 1, borderBottomColor: colors.canvas,
  },
  sheetTitle:    { flexShrink: 1, fontSize: 17, fontWeight: "800", color: colors.ink },
  closeBtn:      { padding: 4 },
  body:          { padding: 20, gap: 0 },

  fieldGroup:    { marginBottom: 16 },
  fieldLabel:    { fontSize: 13, fontWeight: "600", color: "#374151", marginBottom: 6 },
  input: {
    backgroundColor: colors.primaryTint, borderRadius: 10,
    borderWidth: 1, borderColor: colors.border,
    paddingHorizontal: 14, paddingVertical: 12,
    fontSize: 15, color: colors.ink,
  },
  inputMulti:  { height: 100, paddingTop: 12 },
  inputError:  { borderColor: ERROR_COL },
  errorText:   { color: ERROR_COL, fontSize: 12, marginTop: 4 },

  switchRow:   { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 4 },
  switchLabel: { fontSize: 14, color: "#374151", fontWeight: "600" },

  selectRow:            { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  selectChip:           { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 8, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.primaryTint },
  selectChipActive:     { backgroundColor: colors.primary, borderColor: colors.primary },
  selectChipText:       { fontSize: 13, fontWeight: "600", color: "#374151" },
  selectChipTextActive: { color: "#fff", fontWeight: "700" },

  footer: {
    flexDirection: "row", gap: 12, padding: 16,
    borderTopWidth: 1, borderTopColor: colors.canvas,
  },
  cancelBtn:  { flex: 1, paddingVertical: 14, borderRadius: 10, borderWidth: 1.5, borderColor: colors.border, alignItems: "center" },
  cancelText: { fontSize: 15, fontWeight: "700", color: "#374151" },
  saveBtn:    { flex: 2, paddingVertical: 14, borderRadius: 10, backgroundColor: PRIMARY, alignItems: "center" },
  saveText:   { fontSize: 15, fontWeight: "700", color: "#fff" },

  // Direct Image Editor Styles
  imageEditSection: { marginBottom: 4 },
  imageCard: {
    width: "100%",
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.primaryTint,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  imagePreviewContainer: {
    width: "100%",
    height: 180,
    position: "relative",
  },
  imagePreview: {
    width: "100%",
    height: "100%",
    borderRadius: 12,
  },
  uploadingOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(0,0,0,0.5)",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 12,
    zIndex: 10,
  },
  uploadingText: {
    color: "#fff",
    fontSize: 13,
    fontWeight: "600",
  },
  editBadge: {
    position: "absolute",
    bottom: 10,
    right: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(17, 24, 39, 0.85)",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
  },
  editBadgeText: {
    color: "#fff",
    fontSize: 12,
    fontWeight: "700",
  },
  placeholderContainer: {
    paddingVertical: 26,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    width: "100%",
  },
  placeholderIconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  placeholderTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: colors.ink,
  },
  placeholderSub: {
    fontSize: 12,
    color: colors.muted,
  },
  imageActionRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 10,
  },
  actionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: colors.primaryTint,
    borderWidth: 1,
    borderColor: "#BBF7D0",
  },
  actionBtnDanger: {
    backgroundColor: "#FEF2F2",
    borderColor: "#FECACA",
  },
  actionBtnText: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.primaryDark,
  },
  urlToggleBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 10,
    alignSelf: "flex-start",
  },
  urlToggleText: {
    fontSize: 12,
    color: colors.muted,
    fontWeight: "500",
  },
  urlInputBox: {
    marginTop: 8,
  },
});
