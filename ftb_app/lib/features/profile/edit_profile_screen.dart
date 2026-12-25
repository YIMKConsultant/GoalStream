import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/network/api_exception.dart';
import '../../core/routing/app_nav.dart';
import '../../core/theme/app_theme.dart';
import '../../shared/widgets/app_card.dart';
import '../../shared/widgets/detail_scaffold.dart';
import '../../shared/widgets/form_error_banner.dart';
import '../../shared/widgets/primary_button.dart';
import '../auth/auth_controller.dart';

/// Me → Edit profile: the username (the same rule as sign-up), and the way
/// to change the email. Saved on the server, so the website shows it too.
class EditProfileScreen extends StatefulWidget {
  const EditProfileScreen({super.key});

  @override
  State<EditProfileScreen> createState() => _EditProfileScreenState();
}

class _EditProfileScreenState extends State<EditProfileScreen> {
  final _form = GlobalKey<FormState>();
  late final TextEditingController _username;
  bool _busy = false;
  String? _usernameError;
  String? _error;

  @override
  void initState() {
    super.initState();
    _username = TextEditingController(text: context.read<AuthController>().user?.username ?? '');
    _username.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _username.dispose();
    super.dispose();
  }

  bool get _changed => _username.text.trim() != (context.read<AuthController>().user?.username ?? '');

  Future<void> _save() async {
    setState(() {
      _usernameError = null;
      _error = null;
    });
    if (_busy || !_changed || !(_form.currentState?.validate() ?? false)) return;
    FocusScope.of(context).unfocus();
    final auth = context.read<AuthController>();
    setState(() => _busy = true);
    try {
      final user = await auth.updateUsername(_username.text);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Your username is now ${user.username}')));
      Navigator.of(context).pop();
    } on ApiException catch (e) {
      if (!mounted) return;
      if (e.isUnauthorized) {
        await auth.logout();
        if (mounted) setState(() => _error = 'Your session expired. Sign in again.');
      } else if (e.code == 'USERNAME_TAKEN' || e.data?['field'] == 'username') {
        setState(() => _usernameError = e.message);
      } else {
        setState(() => _error = e.message);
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
    final user = context.watch<AuthController>().user;
    return DetailScaffold(
      title: 'Edit profile',
      showAd: false, // account form — no ads
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(AppSpacing.screen),
        child: Form(
          key: _form,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Center(
                child: Container(
                  width: 72,
                  height: 72,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: gs.accentSoft,
                    border: Border.all(color: gs.accent.withValues(alpha: 0.35)),
                  ),
                  child: Text(
                    _username.text.trim().isEmpty ? '?' : _username.text.trim().substring(0, 1).toUpperCase(),
                    style: gs.display.copyWith(color: gs.accentStrong),
                  ),
                ),
              ),
              AppSpacing.gapXl,
              TextFormField(
                controller: _username,
                textInputAction: TextInputAction.done,
                autocorrect: false,
                maxLength: 50,
                autofillHints: const [AutofillHints.username],
                forceErrorText: _usernameError,
                onChanged: (_) {
                  if (_usernameError != null) setState(() => _usernameError = null);
                },
                onFieldSubmitted: (_) => _save(),
                decoration: const InputDecoration(
                  labelText: 'Username',
                  prefixIcon: Icon(Icons.person_outline_rounded),
                  helperText: 'Letters, numbers, dot, dash and underscore',
                ),
                validator: (v) => AccountRules.username(v ?? ''),
              ),
              if (_error != null) ...[AppSpacing.gapMd, FormErrorBanner(message: _error!)],
              AppSpacing.gapLg,
              PrimaryButton(
                label: 'Save',
                icon: Icons.check_rounded,
                loading: _busy,
                expand: true,
                onPressed: _changed ? _save : null,
              ),
              AppSpacing.gapXxl,
              Text('EMAIL', style: gs.overline.copyWith(color: gs.textMuted)),
              AppSpacing.gapSm,
              AppCard(
                onTap: () => AppNav.openChangeEmail(context),
                child: Row(
                  children: [
                    Icon(Icons.alternate_email_rounded, size: AppSizes.iconMd, color: gs.textSecondary),
                    AppSpacing.gapMd,
                    Expanded(
                      child: Text(user?.email ?? '', style: gs.body, maxLines: 1, overflow: TextOverflow.ellipsis),
                    ),
                    Text('Change', style: gs.label.copyWith(color: gs.accentStrong)),
                    Icon(Icons.chevron_right_rounded, color: gs.textMuted),
                  ],
                ),
              ),
              AppSpacing.gapSm,
              Text(
                'Changing your email needs your password and a code sent to the new address.',
                style: gs.caption,
              ),
            ],
          ),
        ),
      ),
    );
  }
}
