import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/branding/brand_assets.dart';
import '../../core/config/app_config.dart';
import '../../core/network/goalstream_api.dart';
import '../../core/routing/app_nav.dart';
import '../../core/services/link_service.dart';
import '../../core/services/local_store.dart';
import '../../core/update/app_updater.dart';
import '../../core/theme/app_theme.dart';
import '../../shared/widgets/app_logo.dart';
import '../../shared/widgets/screen_title.dart';
import '../../shared/widgets/section_header.dart';
import '../auth/auth_controller.dart';
import '../favorites/favorites_controller.dart';
import '../feed/feed_controller.dart';
import 'widgets/account_card.dart';
import 'widgets/settings_group.dart';

/// The "Me" tab: account, shortcuts and About.
class MeScreen extends StatefulWidget {
  const MeScreen({super.key});

  @override
  State<MeScreen> createState() => _MeScreenState();
}

class _MeScreenState extends State<MeScreen> {
  late bool _launchSound;
  bool _checking = false;

  /// Support replies not read yet — shown on Help & support.
  int _unread = 0;

  Future<void> _loadUnread() async {
    if (!context.read<AuthController>().signedIn) return;
    try {
      final n = await context.read<GoalStreamApi>().unreadTickets();
      if (mounted) setState(() => _unread = n);
    } catch (_) {
      // Offline — no badge.
    }
  }

  Future<void> _open(Future<void> Function(BuildContext) route) async {
    await route(context);
    if (mounted) _loadUnread();
  }

  Future<void> _checkForUpdates() async {
    if (_checking) return;
    setState(() => _checking = true);
    try {
      await AppUpdater.instance.checkNow(context);
    } finally {
      if (mounted) setState(() => _checking = false);
    }
  }

  void _openSite(String path) => LinkService.openExternal('${AppConfig.websiteUrl}$path');

  void _setLaunchSound(bool on) {
    setState(() => _launchSound = on);
    context.read<LocalStore>().setLaunchSound(on);
  }

  @override
  void initState() {
    super.initState();
    _launchSound = context.read<LocalStore>().launchSound;
    // The stored account is a snapshot from sign-in time; refresh it.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      context.read<AuthController>().refreshUser();
      _loadUnread();
    });
  }

  /// "Log out?" — Log out / No. Logging out deletes the token on the
  /// server and on this phone.
  Future<void> _confirmSignOut(BuildContext context) async {
    final auth = context.read<AuthController>();
    final gs = context.gs;
    final name = auth.user?.username;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        icon: Icon(Icons.logout_rounded, color: gs.danger),
        title: const Text('Log out?', textAlign: TextAlign.center),
        content: Text(
          name == null ? 'You can keep browsing as a guest.' : "You're signed in as $name. You can keep browsing as a guest.",
          textAlign: TextAlign.center,
        ),
        actionsAlignment: MainAxisAlignment.center,
        actions: [
          Row(
            children: [
              Expanded(
                child: OutlinedButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('No')),
              ),
              AppSpacing.gapMd,
              Expanded(
                child: FilledButton(
                  style: FilledButton.styleFrom(backgroundColor: gs.danger, foregroundColor: Colors.white),
                  onPressed: () => Navigator.pop(ctx, true),
                  child: const Text('Log out'),
                ),
              ),
            ],
          ),
        ],
      ),
    );
    if (ok != true) return;
    await auth.logout();
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('You are logged out')));
    }
  }

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final auth = context.watch<AuthController>();
    final favCount = context.select<FavoritesController, int>((c) => c.count);
    final teamCount = context.select<FeedController, int>((f) => f.teams.length);

    return ListView(
      physics: const BouncingScrollPhysics(),
      padding: const EdgeInsets.only(bottom: AppSpacing.bottomSafe),
      children: [
        const ScreenTitle(lead: 'Me'),
        AppSpacing.gapLg,
        AccountCard(user: auth.user, onTap: auth.signedIn ? () => AppNav.openEditProfile(context) : null),
        if (auth.signedIn) ...[
          const SectionHeader(title: 'Account', icon: Icons.manage_accounts_outlined),
          SettingsGroup(items: [
            SettingsItem(icon: Icons.edit_outlined, label: 'Edit profile', value: 'Name, email', onTap: () => AppNav.openEditProfile(context)),
            SettingsItem(icon: Icons.key_rounded, label: 'Change password', onTap: () => AppNav.openChangePassword(context)),
            SettingsItem(icon: Icons.devices_rounded, label: 'Signed-in devices', onTap: () => AppNav.openDevices(context)),
            SettingsItem(
              icon: Icons.support_agent_rounded,
              label: 'Help & support',
              value: _unread > 0 ? '$_unread new' : null,
              onTap: () => _open(AppNav.openSupport),
            ),
            SettingsItem(
              icon: Icons.logout_rounded,
              label: 'Log out',
              color: gs.danger,
              onTap: () => _confirmSignOut(context),
            ),
            if (auth.user?.role != 'admin')
              SettingsItem(
                icon: Icons.delete_forever_rounded,
                label: 'Delete account',
                color: gs.danger,
                onTap: () => AppNav.openDeleteAccount(context),
              ),
          ]),
        ],
        const SectionHeader(title: 'Your football', icon: Icons.sports_soccer_rounded),
        SettingsGroup(items: [
          SettingsItem(
            icon: Icons.star_rounded,
            iconColor: gs.favorite,
            label: 'Favorites',
            value: favCount == 0 ? 'None yet' : '$favCount',
            onTap: () => AppNav.openFavorites(context),
          ),
          SettingsItem(icon: Icons.shield_outlined, label: 'Teams', value: '$teamCount', onTap: () => AppNav.openTeams(context)),
          SettingsItem(icon: Icons.search_rounded, label: 'Search', onTap: () => AppNav.openSearch(context)),
        ]),
        const SectionHeader(title: 'App', icon: Icons.tune_rounded),
        SettingsGroup(items: [
          SettingsItem(
            icon: _launchSound ? Icons.volume_up_rounded : Icons.volume_off_rounded,
            label: 'Launch sound',
            onTap: () => _setLaunchSound(!_launchSound),
            trailing: Switch.adaptive(value: _launchSound, onChanged: _setLaunchSound),
          ),
          if (AppUpdater.instance.supported)
            SettingsItem(
              icon: Icons.system_update_rounded,
              label: 'Check for updates',
              onTap: _checkForUpdates,
              trailing: _checking
                  ? const Padding(
                      padding: EdgeInsets.only(right: 4),
                      child: SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2)),
                    )
                  : null,
            ),
        ]),
        const SectionHeader(title: 'About', icon: Icons.info_outline_rounded),
        SettingsGroup(items: [
          SettingsItem(icon: Icons.public_rounded, label: 'Open the website', onTap: () => LinkService.openExternal(AppConfig.websiteUrl)),
          SettingsItem(icon: Icons.privacy_tip_outlined, label: 'Privacy Policy', onTap: () => _openSite('/privacy')),
          SettingsItem(icon: Icons.gavel_rounded, label: 'Terms of Use', onTap: () => _openSite('/terms')),
          SettingsItem(icon: Icons.mail_outline_rounded, label: 'Contact us', onTap: () => _openSite('/contact')),
          SettingsItem(icon: Icons.copyright_rounded, label: 'Copyright & takedown', onTap: () => _openSite('/copyright')),
          if (!auth.signedIn)
            SettingsItem(icon: Icons.person_remove_outlined, label: 'Delete an account', onTap: () => _openSite('/delete-account')),
          SettingsItem(
            icon: Icons.description_outlined,
            label: 'Open-source licences',
            onTap: () => showLicensePage(
              context: context,
              applicationName: 'GoalStream',
              applicationVersion: AppConfig.appVersion,
              applicationLegalese: '© ${DateTime.now().year} GoalStream',
            ),
          ),
          SettingsItem(
            icon: Icons.tag_rounded,
            label: 'Version',
            value: AppConfig.buildNumber > 0 ? '${AppConfig.appVersion} (${AppConfig.buildNumber})' : AppConfig.appVersion,
          ),
        ]),
        AppSpacing.gapXxl,
        const Center(child: Opacity(opacity: 0.8, child: AppLogo.mark(height: 36))),
        AppSpacing.gapSm,
        Center(child: Text(BrandAssets.tagline, style: gs.caption)),
      ],
    );
  }
}
