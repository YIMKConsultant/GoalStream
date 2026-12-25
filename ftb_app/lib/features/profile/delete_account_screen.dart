import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/config/app_config.dart';
import '../../core/network/api_exception.dart';
import '../../core/services/link_service.dart';
import '../../core/theme/app_theme.dart';
import '../../shared/widgets/detail_scaffold.dart';
import '../../shared/widgets/form_error_banner.dart';
import '../auth/auth_controller.dart';
import '../auth/widgets/password_field.dart';
import '../favorites/favorites_controller.dart';

/// Me → Delete account. Google Play requires that an account made in the app
/// can be deleted in the app. The password and the word DELETE confirm it;
/// on success the account, its favourites, support tickets and every
/// signed-in device are gone (POST /api/me/delete) and the phone forgets it.
class DeleteAccountScreen extends StatefulWidget {
  const DeleteAccountScreen({super.key});

  @override
  State<DeleteAccountScreen> createState() => _DeleteAccountScreenState();
}

class _DeleteAccountScreenState extends State<DeleteAccountScreen> {
  final _form = GlobalKey<FormState>();
  final _password = TextEditingController();
  final _confirm = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _password.dispose();
    _confirm.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_busy || !(_form.currentState?.validate() ?? false)) return;
    FocusScope.of(context).unfocus();
    final auth = context.read<AuthController>();
    final favorites = context.read<FavoritesController>();
    final messenger = ScaffoldMessenger.of(context);
    final navigator = Navigator.of(context);
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await auth.deleteAccount(_password.text);
      favorites.clear(); // signed out by now, so this only empties the phone's list
      messenger.showSnackBar(const SnackBar(content: Text('Your account has been deleted')));
      navigator.popUntil((r) => r.isFirst);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _error = switch (e.statusCode) {
          400 => 'That password is not right. Check it and try again.',
          401 => 'Your session expired. Sign in again, then delete your account.',
          0 => 'No connection. Your account was not deleted — try again when you are online.',
          _ => e.message,
        };
      });
    } catch (_) {
      if (mounted) setState(() => _error = 'Something went wrong. Your account was not deleted — try again.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final name = context.select<AuthController, String?>((a) => a.user?.username) ?? 'your account';
    return DetailScaffold(
      title: 'Delete account',
      showAd: false, // account form — no ads
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(AppSpacing.screen),
        child: Form(
          key: _form,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Container(
                padding: const EdgeInsets.all(AppSpacing.md),
                decoration: BoxDecoration(
                  color: gs.danger.withValues(alpha: 0.08),
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: gs.danger.withValues(alpha: 0.35)),
                ),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Icon(Icons.warning_amber_rounded, color: gs.danger),
                    AppSpacing.gapMd,
                    Expanded(
                      child: Text(
                        'This permanently deletes $name: your profile, favourites, support conversations and sign-ins on '
                        'every device. It cannot be undone.',
                        style: gs.body,
                      ),
                    ),
                  ],
                ),
              ),
              AppSpacing.gapLg,
              Text(
                'Sign-in and viewing records kept for security are unlinked from you and erased within 90 days. '
                'You can make a new account at any time.',
                style: gs.bodySmall.copyWith(color: gs.textMuted),
              ),
              AppSpacing.gapLg,
              PasswordField(
                controller: _password,
                label: 'Your password',
                textInputAction: TextInputAction.next,
                validator: (v) => (v ?? '').isEmpty ? 'Enter your password' : null,
              ),
              AppSpacing.gapMd,
              TextFormField(
                controller: _confirm,
                autocorrect: false,
                enableSuggestions: false,
                textCapitalization: TextCapitalization.characters,
                decoration: const InputDecoration(labelText: 'Type DELETE to confirm'),
                validator: (v) => (v ?? '').trim().toUpperCase() == 'DELETE' ? null : 'Type DELETE to confirm',
                onFieldSubmitted: (_) => _submit(),
              ),
              if (_error != null) ...[AppSpacing.gapMd, FormErrorBanner(message: _error!)],
              AppSpacing.gapXl,
              FilledButton.icon(
                style: FilledButton.styleFrom(
                  backgroundColor: gs.danger,
                  foregroundColor: Colors.white,
                  minimumSize: const Size.fromHeight(52),
                ),
                onPressed: _busy ? null : _submit,
                icon: _busy
                    ? const SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                    : const Icon(Icons.delete_forever_rounded),
                label: Text(_busy ? 'Deleting…' : 'Delete account for good'),
              ),
              AppSpacing.gapMd,
              TextButton(
                onPressed: () => LinkService.openExternal('${AppConfig.websiteUrl}/delete-account'),
                child: const Text('What is deleted and what is kept'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
