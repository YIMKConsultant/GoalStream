import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/network/api_exception.dart';
import '../../core/network/goalstream_api.dart';
import '../../core/theme/app_theme.dart';
import '../../shared/widgets/form_error_banner.dart';
import '../../shared/widgets/primary_button.dart';
import 'auth_controller.dart';
import 'widgets/auth_scaffold.dart';
import 'widgets/otp_step.dart';
import 'widgets/password_field.dart';

enum _Step { email, code, password }

/// Forgot password, as on the website: email → 6-digit code (2 minutes) →
/// new password, typed twice. Pops with the email so sign-in can pre-fill it.
class ForgotPasswordScreen extends StatefulWidget {
  const ForgotPasswordScreen({super.key});

  @override
  State<ForgotPasswordScreen> createState() => _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends State<ForgotPasswordScreen> {
  final _emailForm = GlobalKey<FormState>();
  final _passwordForm = GlobalKey<FormState>();
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _confirm = TextEditingController();

  _Step _step = _Step.email;
  bool _busy = false;
  bool _resending = false;
  String? _emailError;
  String? _codeError;
  String? _passwordError;

  String _otpEmail = '';
  DateTime _expiresAt = DateTime.now();
  int _ttl = 120;
  String _resetToken = '';

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    _confirm.dispose();
    super.dispose();
  }

  Future<bool> _sendCode() async {
    final api = context.read<GoalStreamApi>();
    try {
      final sent = await api.forgotPassword(_email.text.trim());
      if (!mounted) return false;
      setState(() {
        _otpEmail = sent.email;
        _ttl = sent.ttlSeconds;
        _expiresAt = DateTime.now().add(Duration(seconds: sent.ttlSeconds));
        _codeError = null;
      });
      return true;
    } on ApiException catch (e) {
      if (mounted) {
        setState(() {
          if (_step == _Step.code) {
            _codeError = e.message;
          } else {
            _emailError = e.message;
          }
        });
      }
    } catch (_) {
      if (mounted) setState(() => _emailError = 'Something went wrong. Try again.');
    }
    return false;
  }

  Future<void> _submitEmail() async {
    setState(() => _emailError = null);
    if (_busy || !(_emailForm.currentState?.validate() ?? false)) return;
    FocusScope.of(context).unfocus();
    setState(() => _busy = true);
    final ok = await _sendCode();
    if (!mounted) return;
    setState(() {
      _busy = false;
      if (ok) _step = _Step.code;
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
    final api = context.read<GoalStreamApi>();
    setState(() {
      _busy = true;
      _codeError = null;
    });
    try {
      final token = await api.verifyResetCode(_otpEmail, code);
      if (!mounted) return;
      setState(() {
        _resetToken = token;
        _step = _Step.password;
      });
    } on ApiException catch (e) {
      if (mounted) {
        setState(() {
          _codeError = e.message;
          if (e.code == 'OTP_EXPIRED' || e.code == 'OTP_LOCKED') _expiresAt = DateTime.now();
        });
      }
    } catch (_) {
      if (mounted) setState(() => _codeError = 'Something went wrong. Try again.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _submitPassword() async {
    setState(() => _passwordError = null);
    if (_busy || !(_passwordForm.currentState?.validate() ?? false)) return;
    FocusScope.of(context).unfocus();
    final api = context.read<GoalStreamApi>();
    setState(() => _busy = true);
    try {
      await api.resetPassword(_otpEmail, _resetToken, _password.text, _confirm.text);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Password updated — sign in with your new password')),
      );
      Navigator.of(context).pop(_otpEmail);
    } on ApiException catch (e) {
      if (!mounted) return;
      if (e.code == 'RESET_EXPIRED') {
        setState(() {
          _step = _Step.email;
          _resetToken = '';
          _emailError = e.message;
        });
      } else {
        setState(() => _passwordError = e.message);
      }
    } catch (_) {
      if (mounted) setState(() => _passwordError = 'Something went wrong. Try again.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final (title, subtitle) = switch (_step) {
      _Step.email => ('Forgot your password?', "Enter your account's email and we'll send you a 6-digit code."),
      _Step.code => ('Check your email', 'Enter the code to continue.'),
      _Step.password => ('Choose a new password', 'Type it twice to make sure it is right.'),
    };

    final Widget body = switch (_step) {
      _Step.email => _emailStep(),
      _Step.code => OtpStep(
          key: const ValueKey('code'),
          email: _otpEmail,
          expiresAt: _expiresAt,
          ttlSeconds: _ttl,
          error: _codeError,
          busy: _busy,
          resending: _resending,
          submitLabel: 'Continue',
          onVerify: _verify,
          onResend: _resend,
          onBack: () => setState(() {
            _step = _Step.email;
            _codeError = null;
          }),
        ),
      _Step.password => _passwordStep(),
    };

    return AuthScaffold(
      title: title,
      subtitle: subtitle,
      form: AnimatedSwitcher(duration: AppMotion.normal, child: body),
      footer: Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Text('Remembered it?', style: gs.bodySmall.copyWith(color: gs.textMuted)),
          TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Sign in')),
        ],
      ),
    );
  }

  Widget _emailStep() {
    return Form(
      key: _emailForm,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          TextFormField(
            controller: _email,
            keyboardType: TextInputType.emailAddress,
            textInputAction: TextInputAction.send,
            autocorrect: false,
            autofocus: true,
            autofillHints: const [AutofillHints.email],
            forceErrorText: _emailError,
            onChanged: (_) {
              if (_emailError != null) setState(() => _emailError = null);
            },
            onFieldSubmitted: (_) => _submitEmail(),
            decoration: const InputDecoration(labelText: 'Email', prefixIcon: Icon(Icons.alternate_email_rounded)),
            validator: (v) => AccountRules.email(v ?? ''),
          ),
          AppSpacing.gapXl,
          PrimaryButton(label: 'Send code', icon: Icons.send_rounded, loading: _busy, expand: true, onPressed: _submitEmail),
        ],
      ),
    );
  }

  Widget _passwordStep() {
    final gs = context.gs;
    return Form(
      key: _passwordForm,
      child: AutofillGroup(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Container(
              padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md, vertical: AppSpacing.sm + 2),
              decoration: BoxDecoration(
                color: gs.success.withValues(alpha: 0.12),
                borderRadius: AppRadii.smAll,
                border: Border.all(color: gs.success.withValues(alpha: 0.35)),
              ),
              child: Row(
                children: [
                  Icon(Icons.check_circle_outline_rounded, size: AppSizes.iconMd, color: gs.success),
                  AppSpacing.gapSm,
                  Text('Email confirmed', style: gs.bodySmall.copyWith(color: gs.success, fontWeight: FontWeight.w700)),
                ],
              ),
            ),
            AppSpacing.gapLg,
            PasswordField(
              controller: _password,
              label: 'New password',
              textInputAction: TextInputAction.next,
              autofillHints: const [AutofillHints.newPassword],
              validator: (v) => AccountRules.password(v ?? ''),
            ),
            AppSpacing.gapMd,
            PasswordField(
              controller: _confirm,
              label: 'Confirm new password',
              autofillHints: const [AutofillHints.newPassword],
              validator: (v) => v != _password.text ? "The two passwords don't match" : null,
              onSubmitted: (_) => _submitPassword(),
            ),
            if (_passwordError != null) ...[AppSpacing.gapMd, FormErrorBanner(message: _passwordError!)],
            AppSpacing.gapXl,
            PrimaryButton(label: 'Update password', icon: Icons.lock_reset_rounded, loading: _busy, expand: true, onPressed: _submitPassword),
            AppSpacing.gapSm,
            Text(
              "You'll be signed out on every device and can sign in with the new password.",
              textAlign: TextAlign.center,
              style: gs.caption,
            ),
          ],
        ),
      ),
    );
  }
}
