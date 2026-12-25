import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/network/api_exception.dart';
import '../../core/routing/app_nav.dart';
import '../../core/routing/app_routes.dart';
import '../../core/theme/app_theme.dart';
import '../../shared/widgets/form_error_banner.dart';
import '../../shared/widgets/primary_button.dart';
import 'auth_controller.dart';
import 'widgets/auth_scaffold.dart';
import 'widgets/otp_step.dart';
import 'widgets/password_field.dart';

/// Sign up in two steps, as on the website: the details, then the 6-digit
/// code emailed to the address (valid 2 minutes). The account is created
/// only when the code is right.
class SignupScreen extends StatefulWidget {
  const SignupScreen({super.key});

  @override
  State<SignupScreen> createState() => _SignupScreenState();
}

class _SignupScreenState extends State<SignupScreen> {
  final _form = GlobalKey<FormState>();
  final _username = TextEditingController();
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _confirm = TextEditingController();

  bool _codeStep = false;
  bool _busy = false;
  bool _resending = false;
  String? _error;
  String? _codeError;
  String? _usernameError;
  String? _emailError;

  String _otpEmail = '';
  DateTime _expiresAt = DateTime.now();
  int _ttl = 120;

  @override
  void dispose() {
    _username.dispose();
    _email.dispose();
    _password.dispose();
    _confirm.dispose();
    super.dispose();
  }

  /// A taken username / email goes back to the form, under that field.
  bool _showFieldError(ApiException e) {
    if (e.code == 'EMAIL_TAKEN') {
      setState(() {
        _emailError = e.message;
        _codeStep = false;
      });
      return true;
    }
    if (e.code == 'USERNAME_TAKEN') {
      setState(() {
        _usernameError = e.message;
        _codeStep = false;
      });
      return true;
    }
    return false;
  }

  /// Ask for a code. Returns false (and shows why) when refused.
  Future<bool> _sendCode() async {
    final auth = context.read<AuthController>();
    try {
      final sent = await auth.signupStart(_username.text, _email.text, _password.text);
      if (!mounted) return false;
      setState(() {
        _otpEmail = sent.email;
        _ttl = sent.ttlSeconds;
        _expiresAt = DateTime.now().add(Duration(seconds: sent.ttlSeconds));
        _codeError = null;
      });
      return true;
    } on ApiException catch (e) {
      if (!mounted || _showFieldError(e)) return false;
      setState(() {
        if (_codeStep) {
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
      _usernameError = null;
      _emailError = null;
    });
    if (_busy || !(_form.currentState?.validate() ?? false)) return;
    FocusScope.of(context).unfocus();
    setState(() {
      _busy = true;
      _error = null;
    });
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
      final user = await auth.signupVerify(_otpEmail, code);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Account created — welcome, ${user.username}!')));
      Navigator.of(context).pop();
    } on ApiException catch (e) {
      if (!mounted || _showFieldError(e)) return;
      setState(() {
        _codeError = e.message;
        // Expired or too many tries: stop the timer so Resend opens.
        if (e.code == 'OTP_EXPIRED' || e.code == 'OTP_LOCKED') _expiresAt = DateTime.now();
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
    return AuthScaffold(
      title: _codeStep ? 'Check your email' : 'Create your account',
      subtitle:
          _codeStep ? 'Enter the code to confirm your email and finish signing up.' : 'Free — and you can watch more matches a day than as a guest.',
      form: AnimatedSwitcher(
        duration: AppMotion.normal,
        child: _codeStep
            ? OtpStep(
                key: const ValueKey('code'),
                email: _otpEmail,
                expiresAt: _expiresAt,
                ttlSeconds: _ttl,
                error: _codeError,
                busy: _busy,
                resending: _resending,
                submitLabel: 'Verify & create account',
                onVerify: _verify,
                onResend: _resend,
                onBack: () => setState(() {
                  _codeStep = false;
                  _codeError = null;
                }),
              )
            : _detailsForm(),
      ),
      footer: Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Text('Already have an account?', style: gs.bodySmall.copyWith(color: gs.textMuted)),
          TextButton(onPressed: () => AppNav.replaceWith(context, AppRoutes.login), child: const Text('Sign in')),
        ],
      ),
    );
  }

  Widget _detailsForm() {
    final gs = context.gs;
    return Form(
      key: _form,
      child: AutofillGroup(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            TextFormField(
              controller: _username,
              textInputAction: TextInputAction.next,
              autocorrect: false,
              autofillHints: const [AutofillHints.newUsername],
              forceErrorText: _usernameError,
              onChanged: (_) {
                if (_usernameError != null) setState(() => _usernameError = null);
              },
              decoration: const InputDecoration(labelText: 'Username', prefixIcon: Icon(Icons.person_outline_rounded)),
              validator: (v) => AccountRules.username(v ?? ''),
            ),
            AppSpacing.gapMd,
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
              decoration: const InputDecoration(labelText: 'Email', prefixIcon: Icon(Icons.alternate_email_rounded)),
              validator: (v) => AccountRules.email(v ?? ''),
            ),
            AppSpacing.gapMd,
            PasswordField(
              controller: _password,
              textInputAction: TextInputAction.next,
              autofillHints: const [AutofillHints.newPassword],
              validator: (v) => AccountRules.password(v ?? ''),
            ),
            AppSpacing.gapMd,
            PasswordField(
              controller: _confirm,
              label: 'Confirm password',
              autofillHints: const [AutofillHints.newPassword],
              validator: (v) => v != _password.text ? 'Passwords do not match' : null,
              onSubmitted: (_) => _submitDetails(),
            ),
            if (_error != null) ...[AppSpacing.gapMd, FormErrorBanner(message: _error!)],
            AppSpacing.gapXl,
            PrimaryButton(label: 'Continue', icon: Icons.arrow_forward_rounded, loading: _busy, expand: true, onPressed: _submitDetails),
            AppSpacing.gapSm,
            Text(
              "We'll email you a 6-digit code to confirm the address.",
              textAlign: TextAlign.center,
              style: gs.caption,
            ),
          ],
        ),
      ),
    );
  }
}
