import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/network/api_exception.dart';
import '../../core/theme/app_theme.dart';
import '../../shared/widgets/detail_scaffold.dart';
import '../../shared/widgets/form_error_banner.dart';
import '../../shared/widgets/primary_button.dart';
import '../auth/auth_controller.dart';
import '../auth/widgets/otp_step.dart';
import '../auth/widgets/password_field.dart';

/// Me → Edit profile → Change email, in two steps: the new address and your
/// password (so a borrowed, signed-in phone is not enough), then the code we
/// email to the new address (so it really is yours). The old address is told
/// once it has changed.
class ChangeEmailScreen extends StatefulWidget {
  const ChangeEmailScreen({super.key});

  @override
  State<ChangeEmailScreen> createState() => _ChangeEmailScreenState();
}

class _ChangeEmailScreenState extends State<ChangeEmailScreen> {
  final _form = GlobalKey<FormState>();
  final _email = TextEditingController();
  final _password = TextEditingController();
  bool _codeStep = false;
  bool _busy = false;
  bool _resending = false;
  String? _emailError;
  String? _error;
  String? _codeError;
  String _sentTo = '';
  int _ttl = 120;
  DateTime _expiresAt = DateTime.now();

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  /// Ask for a code. Returns false (and shows why) when refused.
  Future<bool> _sendCode() async {
    final auth = context.read<AuthController>();
    try {
      final sent = await auth.emailChangeStart(_email.text, _password.text);
      if (!mounted) return false;
      setState(() {
        _sentTo = sent.email;
        _ttl = sent.ttlSeconds;
        _expiresAt = DateTime.now().add(Duration(seconds: sent.ttlSeconds));
        _codeError = null;
      });
      return true;
    } on ApiException catch (e) {
      if (!mounted) return false;
      if (e.isUnauthorized) {
        await auth.logout();
        if (mounted) setState(() => _error = 'Your session expired. Sign in again.');
        return false;
      }
      setState(() {
        if (e.code == 'EMAIL_TAKEN' || e.data?['field'] == 'email') {
          _emailError = e.message;
          _codeStep = false;
        } else if (_codeStep) {
          _codeError = e.message;
        } else {
          _error = e.message;
        }
      });
    } catch (_) {
      if (mounted) setState(() => _error = 'Something went wrong. Try again.');
    }
    return false;
  }

  Future<void> _submitDetails() async {
    setState(() {
      _emailError = null;
      _error = null;
    });
    if (_busy || !(_form.currentState?.validate() ?? false)) return;
    FocusScope.of(context).unfocus();
    setState(() => _busy = true);
    final ok = await _sendCode();
    if (!mounted) return;
    setState(() {
      _busy = false;
      if (ok) _codeStep = true;
    });
  }

  Future<void> _resend() async {
    setState(() => _resending = true);
    final ok = await _sendCode();
    if (!mounted) return;
    setState(() => _resending = false);
    if (ok) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('A new code is on its way')));
  }

  Future<void> _verify(String code) async {
    final auth = context.read<AuthController>();
    setState(() {
      _busy = true;
      _codeError = null;
    });
    try {
      final user = await auth.emailChangeVerify(_sentTo, code);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Your email is now ${user.email}')));
      Navigator.of(context).pop();
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        if (e.code == 'EMAIL_TAKEN') {
          _emailError = e.message;
          _codeStep = false;
        } else {
          _codeError = e.message;
          // Expired or too many tries: stop the timer so Resend opens.
          if (e.code == 'OTP_EXPIRED' || e.code == 'OTP_LOCKED') _expiresAt = DateTime.now();
        }
      });
    } catch (_) {
      if (mounted) setState(() => _codeError = 'Something went wrong. Try again.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final current = context.watch<AuthController>().user?.email ?? '';
    return DetailScaffold(
      title: _codeStep ? 'Check your email' : 'Change email',
      showAd: false, // account form — no ads
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(AppSpacing.screen),
        child: AnimatedSwitcher(
          duration: AppMotion.normal,
          child: _codeStep
              ? OtpStep(
                  key: const ValueKey('code'),
                  email: _sentTo,
                  expiresAt: _expiresAt,
                  ttlSeconds: _ttl,
                  error: _codeError,
                  busy: _busy,
                  resending: _resending,
                  submitLabel: 'Confirm new email',
                  onVerify: _verify,
                  onResend: _resend,
                  onBack: () => setState(() {
                    _codeStep = false;
                    _codeError = null;
                  }),
                )
              : Form(
                  key: _form,
                  child: Column(
                    key: const ValueKey('details'),
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Text('Now: $current', style: gs.bodySmall.copyWith(color: gs.textMuted)),
                      AppSpacing.gapLg,
                      TextFormField(
                        controller: _email,
                        keyboardType: TextInputType.emailAddress,
                        textInputAction: TextInputAction.next,
                        autocorrect: false,
                        autofillHints: const [AutofillHints.email],
                        forceErrorText: _emailError,
                        onChanged: (_) {
                          if (_emailError != null) setState(() => _emailError = null);
                        },
                        decoration: const InputDecoration(labelText: 'New email', prefixIcon: Icon(Icons.alternate_email_rounded)),
                        validator: (v) {
                          final problem = AccountRules.email(v ?? '');
                          if (problem != null) return problem;
                          return (v ?? '').trim().toLowerCase() == current.toLowerCase() ? 'That is already your email' : null;
                        },
                      ),
                      AppSpacing.gapMd,
                      PasswordField(
                        controller: _password,
                        label: 'Your password',
                        validator: (v) => (v ?? '').isEmpty ? 'Enter your password' : null,
                        onSubmitted: (_) => _submitDetails(),
                      ),
                      if (_error != null) ...[AppSpacing.gapMd, FormErrorBanner(message: _error!)],
                      AppSpacing.gapXl,
                      PrimaryButton(
                          label: 'Send code', icon: Icons.mark_email_read_outlined, loading: _busy, expand: true, onPressed: _submitDetails),
                      AppSpacing.gapSm,
                      Text(
                        "We'll email a 6-digit code to the new address. Your old address is told once it changes.",
                        textAlign: TextAlign.center,
                        style: gs.caption,
                      ),
                    ],
                  ),
                ),
        ),
      ),
    );
  }
}
