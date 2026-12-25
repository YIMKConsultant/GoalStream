import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/network/api_exception.dart';
import '../../core/theme/app_theme.dart';
import '../../shared/widgets/detail_scaffold.dart';
import '../../shared/widgets/form_error_banner.dart';
import '../../shared/widgets/primary_button.dart';
import '../auth/auth_controller.dart';
import '../auth/widgets/password_field.dart';

class ChangePasswordScreen extends StatefulWidget {
  const ChangePasswordScreen({super.key});

  @override
  State<ChangePasswordScreen> createState() => _ChangePasswordScreenState();
}

class _ChangePasswordScreenState extends State<ChangePasswordScreen> {
  final _form = GlobalKey<FormState>();
  final _current = TextEditingController();
  final _next = TextEditingController();
  final _confirm = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _current.dispose();
    _next.dispose();
    _confirm.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_busy || !(_form.currentState?.validate() ?? false)) return;
    FocusScope.of(context).unfocus();
    final auth = context.read<AuthController>();
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await auth.changePassword(_current.text, _next.text);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Password changed')));
      Navigator.of(context).pop();
    } on ApiException catch (e) {
      if (e.isUnauthorized) {
        await auth.logout();
        if (!mounted) return;
        if (mounted) setState(() => _error = 'Your session expired. Sign in again.');
      } else {
        if (mounted) setState(() => _error = e.message);
      }
    } catch (_) {
      if (mounted) setState(() => _error = 'Something went wrong. Try again.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return DetailScaffold(
      title: 'Change password',
      showAd: false, // account form — no ads
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(AppSpacing.screen),
        child: Form(
          key: _form,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text('Use at least 8 characters.', style: gs.bodySmall.copyWith(color: gs.textMuted)),
              AppSpacing.gapLg,
              PasswordField(
                controller: _current,
                label: 'Current password',
                textInputAction: TextInputAction.next,
                validator: (v) => (v ?? '').isEmpty ? 'Enter your current password' : null,
              ),
              AppSpacing.gapMd,
              PasswordField(
                controller: _next,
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
                validator: (v) => v != _next.text ? 'Passwords do not match' : null,
                onSubmitted: (_) => _submit(),
              ),
              if (_error != null) ...[AppSpacing.gapMd, FormErrorBanner(message: _error!)],
              AppSpacing.gapXl,
              PrimaryButton(label: 'Update password', icon: Icons.key_rounded, loading: _busy, expand: true, onPressed: _submit),
            ],
          ),
        ),
      ),
    );
  }
}
