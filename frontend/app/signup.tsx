import { colors } from "../brand";
import { Link, router } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { AuthButton } from "../components/auth/AuthButton";
import { AuthCard } from "../components/auth/AuthCard";
import { AuthField } from "../components/auth/AuthField";
import { callSendOtp } from "../utils/otpService";
import { userExistsByEmail } from "../utils/auth";
import { registrationStore } from "../utils/registrationStore";
import { ROUTES } from "../utils/routes";
import {
  AuthErrors,
  normalizePhone,
  validateConfirmPassword,
  validateEmail,
  validateMobile,
  validateName,
  validatePassword,
} from "../utils/validation";

export default function CreateAccountScreen() {
  const [name, setName]                       = useState("");
  const [email, setEmail]                     = useState("");
  const [password, setPassword]               = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [mobile, setMobile]                   = useState("");

  const [errors, setErrors] = useState<AuthErrors>({});
  const [loading, setLoading] = useState(false);
  const [submitError, setSubmitError] = useState("");

  const clearError = (field: keyof AuthErrors) => {
    if (errors[field]) setErrors((e) => ({ ...e, [field]: "" }));
  };

  // ── Continue → validate → send OTP → navigate to OTP screen ──────────────
  const handleContinue = async () => {
    setSubmitError("");
    const cleanPassword = password.trim();
    const cleanConfirm = confirmPassword.trim();
    const nextErrors: AuthErrors = {
      name:            validateName(name),
      email:           validateEmail(email),
      password:        validatePassword(cleanPassword),
      confirmPassword: validateConfirmPassword(cleanPassword, cleanConfirm),
      // Mobile is optional - only validate if the user typed something
      phone:           validateMobile(mobile),
    };
    setErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean)) return;

    try {
      setLoading(true);
      const normalizedEmail = email.trim().toLowerCase();
      const exists = await userExistsByEmail(normalizedEmail);
      if (exists) {
        setErrors({ email: "This email address is already registered. Please sign in instead." });
        return;
      }

      await callSendOtp(normalizedEmail);

      const regPayload = {
        email:    normalizedEmail,
        name:     name.trim(),
        password: cleanPassword,
        mobile:   normalizePhone(mobile),
      };
      registrationStore.set(regPayload);

      // Navigate to OTP verification screen
      router.push({
        pathname: "/otp-verification" as const,
        params: regPayload,
      });
    } catch (err: any) {
      const msg: string = err?.message ?? "";
      if (err?.code === "network-error" || msg.includes("Network request failed") || msg.includes("Failed to fetch")) {
        setSubmitError("Could not reach the QuickCart backend. Check your connection and try again.");
      } else {
        setSubmitError(msg || "Could not send the verification code. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthCard
      title="Create account"
      subtitle="Fill in your details to get started."
      scrollable
    >
      {/* ── Row 1: Full name + Mobile ──────────────────────────────────── */}
      <View style={styles.row}>
        <View style={styles.halfField}>
          <AuthField
            label="Full name"
            value={name}
            onChangeText={(val) => { setName(val); clearError("name"); }}
            error={errors.name}
            placeholder="Ayush Sharma"
            autoCapitalize="words"
            autoComplete="name"
            textContentType="name"
          />
        </View>
        <View style={styles.halfField}>
          <AuthField
            label="Mobile (optional)"
            value={mobile}
            onChangeText={(val) => { setMobile(val); clearError("phone"); }}
            error={errors.phone}
            placeholder="10-digit"
            keyboardType="phone-pad"
            autoComplete="tel"
            textContentType="telephoneNumber"
          />
        </View>
      </View>

      {/* ── Row 2: Email (full width) ──────────────────────────────────── */}
      <AuthField
        label="Email address"
        value={email}
        onChangeText={(val) => { setEmail(val); clearError("email"); }}
        error={errors.email}
        placeholder="you@example.com"
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        textContentType="emailAddress"
      />

      {/* ── Row 3: Password + Confirm password ────────────────────────── */}
      <View style={styles.row}>
        <View style={styles.halfField}>
          <AuthField
            label="Password"
            value={password}
            onChangeText={(val) => { setPassword(val); clearError("password"); }}
            error={errors.password}
            placeholder="Min 6 chars"
            secureTextEntry
            autoComplete="new-password"
            textContentType="newPassword"
          />
        </View>
        <View style={styles.halfField}>
          <AuthField
            label="Confirm password"
            value={confirmPassword}
            onChangeText={(val) => { setConfirmPassword(val); clearError("confirmPassword"); }}
            error={errors.confirmPassword}
            placeholder="Repeat password"
            secureTextEntry
            autoComplete="new-password"
            textContentType="newPassword"
          />
        </View>
      </View>

      {/* ── OTP hint ──────────────────────────────────────────────────── */}
      <View style={styles.hint}>
        <Text style={styles.hintText}>
          We&apos;ll send a 6-digit code to your email to verify your account.
        </Text>
      </View>

      {submitError ? (
        <Text accessibilityRole="alert" style={styles.submitError}>{submitError}</Text>
      ) : null}

      {/* ── Continue (sends OTP + navigates to verify screen) ─────────── */}
      <AuthButton
        label="Send Verification Code"
        onPress={handleContinue}
        loading={loading}
      />

      <Text style={styles.footerText}>
        Already have an account?{" "}
        <Link href={ROUTES.login} style={styles.linkStrong}>Sign in</Link>
      </Text>
    </AuthCard>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    gap: 10,
    marginBottom: 0,
  },
  halfField: {
    flex: 1,
  },
  hint: {
    backgroundColor: colors.canvas,
    borderRadius: 8,
    padding: 10,
    marginBottom: 14,
  },
  hintText: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 17,
    textAlign: "center",
  },
  submitError: { color: colors.danger, marginBottom: 12, textAlign: "center" },
  footerText: {
    color:     colors.muted,
    fontSize:  14,
    lineHeight: 21,
    marginTop: 16,
    textAlign: "center",
  },
  linkStrong: { color: colors.primary, fontWeight: "900" },
});
