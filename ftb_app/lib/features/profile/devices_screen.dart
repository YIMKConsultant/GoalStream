import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/network/api_exception.dart';
import '../../core/network/goalstream_api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/date_format.dart';
import '../../shared/models/models.dart';
import '../../shared/widgets/app_card.dart';
import '../../shared/widgets/detail_scaffold.dart';
import '../../shared/widgets/empty_state.dart';
import '../../shared/widgets/skeleton.dart';
import '../auth/auth_controller.dart';

/// Me → Signed-in devices: where the account is signed in, with a way to
/// sign any other device out — or all of them at once.
class DevicesScreen extends StatefulWidget {
  const DevicesScreen({super.key});

  @override
  State<DevicesScreen> createState() => _DevicesScreenState();
}

class _DevicesScreenState extends State<DevicesScreen> {
  List<DeviceSession>? _list;
  String? _error;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final list = await context.read<GoalStreamApi>().sessions();
      if (mounted) {
        setState(() {
          _list = list;
          _error = null;
        });
      }
    } on ApiException catch (e) {
      if (e.isUnauthorized && mounted) await context.read<AuthController>().sessionRejected();
      if (mounted) setState(() => _error = e.message);
    } catch (_) {
      if (mounted) setState(() => _error = 'Could not load your devices.');
    }
  }

  Future<void> _run(Future<void> Function() action, String done) async {
    final messenger = ScaffoldMessenger.of(context);
    setState(() => _busy = true);
    try {
      await action();
      messenger.showSnackBar(SnackBar(content: Text(done)));
      await _load();
    } on ApiException catch (e) {
      messenger.showSnackBar(SnackBar(content: Text(e.message)));
    } catch (_) {
      messenger.showSnackBar(const SnackBar(content: Text('Something went wrong. Try again.')));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _signOutOthers() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Sign out other devices?'),
        content: const Text('Every other phone and browser has to sign in again. This one stays signed in.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Sign out')),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    final api = context.read<GoalStreamApi>();
    await _run(() async => api.revokeOtherSessions(), 'Signed out on every other device');
  }

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final list = _list;
    final others = list?.where((s) => !s.current).length ?? 0;
    return DetailScaffold(
      title: 'Signed-in devices',
      showAd: false,
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(0, AppSpacing.md, 0, AppSpacing.bottomSafe),
          children: [
            if (list == null && _error == null)
              for (var i = 0; i < 3; i++)
                const Padding(
                  padding: EdgeInsets.fromLTRB(AppSpacing.screen, 0, AppSpacing.screen, AppSpacing.sm),
                  child: Skeleton(height: 64),
                )
            else if (list == null)
              EmptyState(icon: Icons.cloud_off_rounded, title: 'Could not load', message: _error, primaryLabel: 'Try again', onPrimary: _load)
            else ...[
              for (final s in list)
                AppCard(
                  margin: const EdgeInsets.fromLTRB(AppSpacing.screen, 0, AppSpacing.screen, AppSpacing.sm),
                  child: Row(
                    children: [
                      Icon(s.isPhone ? Icons.smartphone_rounded : Icons.laptop_rounded, color: gs.textSecondary, size: AppSizes.iconLg),
                      AppSpacing.gapMd,
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text.rich(
                              TextSpan(children: [
                                TextSpan(text: s.deviceName),
                                if (s.current) TextSpan(text: '  · This device', style: TextStyle(color: gs.success, fontWeight: FontWeight.w800)),
                              ]),
                              style: gs.subtitle,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                            AppSpacing.gapXs,
                            Text(
                              'Active ${DateFmt.dateTime(s.lastUsedAt)}${s.country != null ? ' · ${s.country}' : ''}',
                              style: gs.caption,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ],
                        ),
                      ),
                      if (!s.current)
                        IconButton(
                          tooltip: 'Sign this device out',
                          onPressed: _busy
                              ? null
                              : () {
                                  final api = context.read<GoalStreamApi>();
                                  _run(() => api.revokeSession(s.id), 'Device signed out');
                                },
                          icon: Icon(Icons.close_rounded, color: gs.textMuted),
                        ),
                    ],
                  ),
                ),
              if (others > 0)
                Padding(
                  padding: const EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.md, AppSpacing.screen, 0),
                  child: OutlinedButton.icon(
                    onPressed: _busy ? null : _signOutOthers,
                    icon: const Icon(Icons.logout_rounded, size: AppSizes.iconMd),
                    label: const Text('Sign out on all other devices'),
                  ),
                ),
            ],
          ],
        ),
      ),
    );
  }
}
