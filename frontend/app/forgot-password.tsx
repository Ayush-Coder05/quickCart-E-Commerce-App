import { colors } from "../brand";
import { Link, router } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { AuthButton } from "../components/auth/AuthButton";
import { AuthCard } from "../components/auth/AuthCard";
import { AuthField } from "../components/auth/AuthField";
import { OtpInput } from "../components/auth/OtpInput";
import { api } from "../utils/api";
import { resetPasswordWithOtp } from "../utils/auth";
import { ROUTES } from "../utils/routes";
import { AuthErrors, validateEmail, validatePassword, validateConfirmPassword, validateOtp } from "../utils/validation";

export default function ResetPasswordScreen() {
  const [step, setStep] = useState<"request" | "reset" | "success">("request");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errors, setErrors] = useState<AuthErrors>({});
  const [requestError, setRequestError] = useState("");
  const [codeResent, setCodeResent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resetKey, setResetKey] = useState(0);

  const normalizedEmail = email.trim().toLowerCase();

  const handleSendReset = async () => {
    if (loading) return;
    setRequestError("");
    setCodeResent(false);
    const emailError = validateEmail(normalizedEmail);
    setErrors({ email: emailError });
    if (emailError) return;

    try {
      setLoading(true);
      await api.post("/api/auth/send-reset-otp", { email: normalizedEmail });
      setOtp("");
      setResetKey((key) => key + 1);
      setCodeResent(step === "reset");
      setStep("reset");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not send the reset code. Please try again.";
      if ((error as { status?: number })?.status === 404) {
        setErrors({ email: message });
        setStep("request");
      } else {
        setRequestError(message);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    if (loading) return;
    setRequestError("");
    setCodeResent(false);
    const cleanPassword = newPassword.trim();
    const cleanConfirm = confirmPassword.trim();
    const cleanOtp = otp.trim();

    const nextErrors: AuthErrors = {
      password: validatePassword(cleanPassword),
      confirmPassword: validateConfirmPassword(cleanPassword, cleanConfirm),
      otp: validateOtp(cleanOtp),
    };

    setErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean)) return;

    try {
      setLoading(true);
      const confirmed = await resetPasswordWithOtp(normalizedEmail, cleanOtp, cleanPassword);
      if (!confirmed) {
        throw new Error("Could not confirm the password change. Please try again.");
      }
      setOtp("");
      setNewPassword("");
      setConfirmPassword("");
      setStep("success");
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : "Could not reset your password. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  if (step === "success") {
    return (
      <AuthCard title="Password changed successfully" subtitle="Sign in with your new password.">
        <AuthButton label="Sign In" onPress={() => router.replace(ROUTES.login)} />
      </AuthCard>
    );
  }

  const errorMessage = requestError ? (
    <Text accessibilityRole="alert" style={styles.errorMessage}>{requestError}</Text>
  ) : null;

  return (
    <AuthCard
      title={step === "request" ? "Forgot password" : "Set New Password"}
      scrollable={step === "reset"}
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

          {errorMessage}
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
            <TouchableOpacity onPress={() => {
              setRequestError("");
              setCodeResent(false);
              setStep("request");
            }} disabled={loading}>
              <Text style={styles.changeLink}>Change</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.otpLabel}>Verification Code (6 digits)</Text>
          <OtpInput
            onComplete={(val) => setOtp(val)}
            onChange={(val) => {
              setOtp(val);
              if (errors.otp) setErrors((e) => ({ ...e, otp: "" }));
            }}
            error={errors.otp}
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

          {errorMessage}
          {codeResent && (
            <Text accessibilityLiveRegion="polite" style={styles.resendNotice}>
              A new reset code was sent. Check your inbox and spam folder.
            </Text>
          )}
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
    backgroundColor: colors.canvas,
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emailBadgeText: {
    color: "#374151",
    fontSize: 14,
    fontWeight: "600",
  },
  changeLink: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: "700",
  },
  otpLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: "#374151",
    marginBottom: 8,
  },
  errorMessage: {
    color: colors.danger,
    fontSize: 14,
    marginBottom: 12,
  },
  resendNotice: {
    color: "#374151",
    fontSize: 14,
    marginBottom: 12,
  },
  resendRow: {
    marginTop: 14,
    alignItems: "center",
  },
  resendText: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: "600",
  },
  footerText: {
    color: colors.muted,
    fontSize: 14,
    textAlign: "center",
    marginTop: 16,
  },
  linkText: {
    color: colors.primary,
    fontWeight: "600",
  },
});
