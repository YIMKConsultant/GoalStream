import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../../core/routing/app_nav.dart';
import '../../../core/theme/app_theme.dart';
import '../../../shared/models/user.dart';
import '../../../shared/widgets/app_card.dart';
import '../../../shared/widgets/primary_button.dart';
import '../../watch/watch_controller.dart';

/// Signed-in identity, or the invitation to sign in / sign up.
class AccountCard extends StatelessWidget {
  const AccountCard({super.key, required this.user, this.onTap});

  final User? user;

  /// Signed in: opens Edit profile.
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final u = user;
    final quota = context.select<WatchController, String?>((w) => w.quota?.summary);
    if (u == null) {
      return AppCard(
        margin: AppSpacing.screenPadding,
        gradient: gs.trailSoft,
        borderColor: gs.accent.withValues(alpha: 0.3),
        padding: const EdgeInsets.all(AppSpacing.xl),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('You are watching as a guest', style: gs.title),
            AppSpacing.gapXs,
            Text(
              'Guests can watch a limited number of matches a day. Create a free account to watch more, and keep your favourites on the website too.',
              style: gs.bodySmall,
            ),
            if (quota != null) ...[
              AppSpacing.gapSm,
              Text(quota, style: gs.caption.copyWith(color: gs.accentStrong)),
            ],
            AppSpacing.gapLg,
            Row(
              children: [
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: () => AppNav.openLogin(context),
                    icon: const Icon(Icons.login_rounded, size: AppSizes.iconMd),
                    label: const Text('Sign in'),
                  ),
                ),
                AppSpacing.gapMd,
                Expanded(child: PrimaryButton(label: 'Sign up', onPressed: () => AppNav.openSignup(context))),
              ],
            ),
          ],
        ),
      );
    }

    return AppCard(
      margin: AppSpacing.screenPadding,
      padding: const EdgeInsets.all(AppSpacing.lg),
      onTap: onTap,
      child: Row(
        children: [
          Container(
            width: 56,
            height: 56,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: gs.accentSoft,
              border: Border.all(color: gs.accent.withValues(alpha: 0.35)),
            ),
            child: Text(u.initial, style: gs.headline.copyWith(color: gs.accentStrong)),
          ),
          AppSpacing.gapLg,
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(u.username, style: gs.title, maxLines: 1, overflow: TextOverflow.ellipsis),
                Text(u.email, style: gs.bodySmall.copyWith(color: gs.textMuted), maxLines: 1, overflow: TextOverflow.ellipsis),
                AppSpacing.gapXs,
                Text(u.roleLabel.toUpperCase(), style: gs.overline.copyWith(color: gs.accentStrong)),
                if (quota != null) Text(quota, style: gs.caption),
              ],
            ),
          ),
          if (onTap != null) Icon(Icons.edit_outlined, size: AppSizes.iconMd, color: gs.textMuted, semanticLabel: 'Edit profile'),
        ],
      ),
    );
  }
}
