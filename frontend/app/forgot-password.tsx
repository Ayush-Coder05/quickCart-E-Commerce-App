import { Link, router } from "expo-router";
import { useState } from "react";
import { Alert, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { AuthButton } from "../components/auth/AuthButton";
import { AuthCard } from "../components/auth/AuthCard";
import { AuthField } from "../components/auth/AuthField";
import { OtpInput } from "../components/auth/OtpInput";
import { api } from "../utils/api";
import { resetPasswordWithOtp } from "../utils/auth";
import { ROUTES } from "../utils/routes";
import { AuthErrors, validateEmail, validatePassword, validateConfirmPassword } from "../utils/validation";

export default function ResetPasswordScreen() {
  const [step, setStep] = useState<"request" | "reset">("request");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errors, setErrors] = useState<AuthErrors>({});
  const [loading, setLoading] = useState(false);
  const [resetKey, setResetKey] = useState(0);

  const normalizedEmail = email.trim().toLowerCase();

  const handleSendReset = async () => {
    const emailError = validateEmail(normalizedEmail);
    setErrors({ email: emailError });
    if (emailError) return;

    try {
      setLoading(true);
      await api.post("/api/auth/send-reset-otp", { email: normalizedEmail });
      setOtp("");
      setResetKey((key) => key + 1);
      Alert.alert(
        "Verification Code Sent",
        `We have sent a 6-digit reset code to ${normalizedEmail}. Please check your inbox and spam folder.`
      );
      setStep("reset");
    } catch (error: any) {
      if (error?.status === 404) {
        setErrors({ email: error.message });
        setStep("request");
      } else {
        Alert.alert("Error", error?.message || "Could not send the reset code. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    const cleanPassword = newPassword.trim();
    const cleanConfirm = confirmPassword.trim();
    const cleanOtp = otp.trim();

    const nextErrors: AuthErrors = {
      password: validatePassword(cleanPassword),
      confirmPassword: validateConfirmPassword(cleanPassword, cleanConfirm),
    };

    if (!cleanOtp || cleanOtp.length !== 6) {
      nextErrors.phone = "Please enter the 6-digit verification code.";
    }

    setErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean)) return;

    try {
      setLoading(true);
      await resetPasswordWithOtp(normalizedEmail, cleanOtp, cleanPassword);
      Alert.alert(
        "Password Reset Successful",
        "Your password has been reset successfully. You can now sign in with your new password.",
        [{ text: "Sign in", onPress: () => router.replace(ROUTES.login) }]
      );
    } catch (error: any) {
      Alert.alert("Reset Failed", error?.message || "Could not reset password. Please check the code and try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthCard
      title={step === "request" ? "Forgot password" : "Set New Password"}
      subtitle={
        step === "request"
          ? "Enter your email to receive a password reset code."
          : `Enter the code sent to ${normalizedEmail}`
      }
    >
      {step === "request" ? (
        <>
          <AuthField
            label="Email address"
            value={email}
            editable={!loading}
            onChangeText={(val) => {
              setEmail(val);
              if (errors.email) setErrors((e) => ({ ...e, email: "" }));
            }}
            error={errors.email}
            placeholder="you@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            textContentType="emailAddress"
          />

          <AuthButton
            label="Send reset code"
            onPress={handleSendReset}
            loading={loading}
          />

          <Text style={styles.footerText}>
            Remember your password?{" "}
            <Link href={ROUTES.login} style={styles.linkText}>
              Sign in
            </Link>
          </Text>
        </>
      ) : (
        <>
          <View style={styles.emailBadge}>
            <Text style={styles.emailBadgeText}>{normalizedEmail}</Text>
            <TouchableOpacity onPress={() => setStep("request")} disabled={loading}>
              <Text style={styles.changeLink}>Change</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.otpLabel}>Verification Code (6 digits)</Text>
          <OtpInput
            onComplete={(val) => setOtp(val)}
            onChange={(val) => {
              setOtp(val);
              if (errors.phone) setErrors((e) => ({ ...e, phone: "" }));
            }}
            error={errors.phone}
            resetKey={resetKey}
          />

          <AuthField
            label="New Password"
            value={newPassword}
            onChangeText={(val) => {
              setNewPassword(val);
              if (errors.password) setErrors((e) => ({ ...e, password: "" }));
            }}
            error={errors.password}
            placeholder="At least 6 characters"
            secureTextEntry
            autoComplete="password-new"
          />

          <AuthField
            label="Confirm New Password"
            value={confirmPassword}
            onChangeText={(val) => {
              setConfirmPassword(val);
              if (errors.confirmPassword) setErrors((e) => ({ ...e, confirmPassword: "" }));
            }}
            error={errors.confirmPassword}
            placeholder="Re-enter new password"
            secureTextEntry
            autoComplete="password-new"
          />

          <AuthButton
            label="Reset Password"
            onPress={handleResetPassword}
            loading={loading}
          />

          <View style={styles.resendRow}>
            <TouchableOpacity onPress={handleSendReset} disabled={loading}>
              <Text style={styles.resendText}>Resend Code</Text>
            </TouchableOpacity>
          </View>
        </>
      )}
    </AuthCard>
  );
}

const styles = StyleSheet.create({
  emailBadge: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: "#F3F4F6",
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  emailBadgeText: {
    color: "#374151",
    fontSize: 14,
    fontWeight: "600",
  },
  changeLink: {
    color: "#16A34A",
    fontSize: 13,
    fontWeight: "700",
  },
  otpLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: "#374151",
    marginBottom: 8,
  },
  resendRow: {
    marginTop: 14,
    alignItems: "center",
  },
  resendText: {
    color: "#16A34A",
    fontSize: 14,
    fontWeight: "600",
  },
  footerText: {
    color: "#6B7280",
    fontSize: 14,
    textAlign: "center",
    marginTop: 16,
  },
  linkText: {
    color: "#16A34A",
    fontWeight: "600",
  },
});
