import 'json_utils.dart';

/// A 6-digit code was emailed (sign-up or password reset).
class OtpSent {
  const OtpSent({required this.email, required this.ttlSeconds, required this.resendAfterSeconds});

  final String email;

  /// How long the code works (2 minutes by default).
  final int ttlSeconds;
  final int resendAfterSeconds;

  factory OtpSent.fromJson(Map<String, dynamic> j) => OtpSent(
        email: Json.str(j['email']),
        ttlSeconds: Json.integer(j['ttl_seconds'], 120),
        resendAfterSeconds: Json.integer(j['resend_after'], 30),
      );
}
