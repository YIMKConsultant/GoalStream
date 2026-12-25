import 'dart:io';

import 'package:flutter/material.dart';

import '../../shared/widgets/primary_button.dart';
import '../config/app_config.dart';
import '../services/link_service.dart';
import '../theme/app_theme.dart';
import 'app_updater.dart';

/// The update prompt. Optional updates can be put off with "Later"; required
/// ones can't be dismissed at all (barrier and back button are locked), so
/// the app stays unusable until the new build is installed.
Future<void> showUpdateDialog(BuildContext context, UpdateDecision decision) {
  return showDialog<void>(
    context: context,
    barrierDismissible: false,
    useRootNavigator: true,
    barrierColor: Colors.black.withValues(alpha: 0.72),
    builder: (_) => _UpdateDialog(decision: decision),
  );
}

enum _Phase { offer, downloading, verifying, ready, error }

class _UpdateDialog extends StatefulWidget {
  const _UpdateDialog({required this.decision});
  final UpdateDecision decision;

  @override
  State<_UpdateDialog> createState() => _UpdateDialogState();
}

class _UpdateDialogState extends State<_UpdateDialog> with WidgetsBindingObserver {
  _Phase _phase = _Phase.offer;
  DownloadProgress? _progress;
  String? _error;
  File? _apk;
  UpdateCancelToken? _cancel;
  bool _needsInstallPermission = false;

  AppUpdateInfo get _info => widget.decision.info!;
  bool get _required => widget.decision.isRequired;
  bool get _reinstall => widget.decision.needsReinstall;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _cancel?.cancel();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // Back from "Allow from this source": if it is allowed now, go straight on.
    if (state == AppLifecycleState.resumed && _needsInstallPermission) _retryAfterSettings();
  }

  Future<void> _retryAfterSettings() async {
    if (await AppUpdater.instance.canInstall()) {
      if (!mounted) return;
      setState(() => _needsInstallPermission = false);
      await _install();
    }
  }

  // ── Actions ───────────────────────────────────────────────────────────────

  Future<void> _startDownload() async {
    final cancel = UpdateCancelToken();
    setState(() {
      _phase = _Phase.downloading;
      _progress = null;
      _error = null;
      _cancel = cancel;
    });
    try {
      final file = await AppUpdater.instance.download(
        _info,
        cancel: cancel,
        onProgress: (p) {
          if (mounted && _phase == _Phase.downloading) setState(() => _progress = p);
        },
        onVerifying: () {
          if (mounted) setState(() => _phase = _Phase.verifying);
        },
      );
      if (!mounted) return;
      setState(() {
        _apk = file;
        _phase = _Phase.ready;
      });
      await _install();
    } on UpdateCancelled {
      if (mounted) setState(() => _phase = _Phase.offer);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _phase = _Phase.error;
        _error = e is UpdateException ? e.message : 'The update could not be downloaded.';
      });
    } finally {
      _cancel = null;
    }
  }

  Future<void> _install() async {
    final apk = _apk;
    if (apk == null) return;
    if (!await AppUpdater.instance.canInstall()) {
      // Android 8+ blocks installs from apps until the user allows it once.
      if (mounted) setState(() => _needsInstallPermission = true);
      return;
    }
    try {
      // Android's installer now opens on top. If the user backs out of it,
      // they land here on "Install" — not at the start of another download.
      await AppUpdater.instance.install(apk);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _phase = _Phase.error;
        _error = e is UpdateException ? e.message : 'The installer could not be started.';
      });
    }
  }

  Future<void> _openSettings() async {
    try {
      await AppUpdater.instance.openInstallSettings();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _needsInstallPermission = false;
        _phase = _Phase.error;
        _error = e is UpdateException ? e.message : 'Could not open the settings page.';
      });
    }
  }

  void _later() {
    AppUpdater.instance.snooze(_info.versionCode);
    Navigator.of(context).pop();
  }

  // ── UI ────────────────────────────────────────────────────────────────────

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return PopScope(
      // Optional updates close on back while nothing is in flight; required ones never do.
      canPop: !_required && (_phase == _Phase.offer || _phase == _Phase.error || _phase == _Phase.ready),
      onPopInvokedWithResult: (didPop, _) {
        if (didPop) AppUpdater.instance.snooze(_info.versionCode);
      },
      child: Dialog(
        backgroundColor: gs.surface,
        insetPadding: const EdgeInsets.symmetric(horizontal: 22, vertical: 40),
        shape: RoundedRectangleBorder(borderRadius: AppRadii.xlAll, side: BorderSide(color: gs.borderStrong)),
        clipBehavior: Clip.antiAlias,
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 420),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              _Header(required: _required, info: _info),
              Flexible(
                child: SingleChildScrollView(
                  padding: const EdgeInsets.fromLTRB(AppSpacing.xl, AppSpacing.xl, AppSpacing.xl, AppSpacing.sm),
                  child: AnimatedSize(
                    duration: AppMotion.normal,
                    curve: AppMotion.curve,
                    alignment: Alignment.topCenter,
                    child: AnimatedSwitcher(
                      duration: AppMotion.normal,
                      child: KeyedSubtree(key: ValueKey('$_phase$_needsInstallPermission'), child: _body(gs)),
                    ),
                  ),
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(AppSpacing.xl, AppSpacing.sm, AppSpacing.xl, AppSpacing.xl),
                child: _actions(gs),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _body(GsTheme gs) {
    if (_needsInstallPermission) {
      return _Message(
        icon: Icons.security_rounded,
        color: gs.accent,
        title: 'One-time permission',
        text: 'Android needs your OK for GoalStream to install its own updates. On the next screen, turn on '
            '“Allow from this source”, then come back — the installer opens by itself.',
      );
    }
    if (_reinstall && _phase == _Phase.offer) return _reinstallBody(gs);
    switch (_phase) {
      case _Phase.offer:
        return _offerBody(gs);
      case _Phase.downloading:
      case _Phase.verifying:
        return _progressBody(gs);
      case _Phase.ready:
        return _Message(
          icon: Icons.verified_rounded,
          color: gs.success,
          title: 'Version ${_info.versionName} is ready',
          text: 'Downloaded and verified. Tap Install and confirm in Android’s installer — '
              'GoalStream reopens on the new version.',
        );
      case _Phase.error:
        return _Message(
          icon: Icons.error_outline_rounded,
          color: gs.danger,
          title: 'Update failed',
          text: _error ?? 'Something went wrong.',
        );
    }
  }

  Widget _offerBody(GsTheme gs) {
    final notes = _info.releaseNotes;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (_required) ...[
          Text(
            'Your version (${widget.decision.installed.versionName}) is no longer supported. '
            'Update to keep watching.',
            style: gs.body.copyWith(color: gs.textSecondary),
          ),
          if (widget.decision.fromCache) ...[
            AppSpacing.gapSm,
            Text('You seem to be offline — connect to the internet to download it.', style: gs.bodySmall.copyWith(color: gs.warning)),
          ],
          AppSpacing.gapLg,
        ],
        _VersionRow(from: widget.decision.installed.versionName, to: _info.versionName, size: _info.fileSize),
        if (notes.isNotEmpty) ...[
          AppSpacing.gapXl,
          Text("WHAT'S NEW", style: gs.overline.copyWith(color: gs.textMuted)),
          AppSpacing.gapSm,
          for (final line in notes.take(8))
            Padding(
              padding: const EdgeInsets.only(bottom: 7),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Container(
                    margin: const EdgeInsets.only(top: 7, right: 10),
                    width: 6,
                    height: 6,
                    decoration: BoxDecoration(gradient: gs.trail, shape: BoxShape.circle),
                  ),
                  Expanded(child: Text(line, style: gs.body.copyWith(color: gs.textPrimary.withValues(alpha: 0.85)))),
                ],
              ),
            ),
          if (notes.length > 8) Text('…and more', style: gs.caption),
        ],
      ],
    );
  }

  /// Signed with another key: Android would refuse the update, so explain the
  /// one-time reinstall instead of offering a download that can't install.
  Widget _reinstallBody(GsTheme gs) {
    Widget step(int n, String text) => Padding(
          padding: const EdgeInsets.only(bottom: AppSpacing.sm),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 22,
                height: 22,
                margin: const EdgeInsets.only(right: AppSpacing.md),
                alignment: Alignment.center,
                decoration: BoxDecoration(color: gs.accentSoft, shape: BoxShape.circle),
                child: Text('$n', style: gs.caption.copyWith(color: gs.accentStrong, fontWeight: FontWeight.w800)),
              ),
              Expanded(child: Text(text, style: gs.body.copyWith(color: gs.textSecondary))),
            ],
          ),
        );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _VersionRow(from: widget.decision.installed.versionName, to: _info.versionName, size: _info.fileSize),
        AppSpacing.gapLg,
        Text('This version needs a fresh install', style: gs.subtitle),
        AppSpacing.gapSm,
        Text(
          'It is signed differently from the GoalStream on this phone, so Android can’t update it in place. It takes a minute:',
          style: gs.body.copyWith(color: gs.textSecondary),
        ),
        AppSpacing.gapMd,
        step(1, 'Download the new version from the website.'),
        step(2, 'Uninstall GoalStream from this phone.'),
        step(3, 'Open the downloaded file to install it. Sign in again and your favourites come back.'),
      ],
    );
  }

  void _openDownloadPage() => LinkService.openExternal('${AppConfig.websiteUrl}/app');

  Widget _progressBody(GsTheme gs) {
    final verifying = _phase == _Phase.verifying;
    final p = _progress;
    final fraction = verifying ? 1.0 : p?.fraction;
    final percent = fraction == null ? null : (fraction * 100).floor();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(verifying ? 'Checking the download…' : 'Downloading ${_info.versionName}…', style: gs.subtitle),
        AppSpacing.gapLg,
        ClipRRect(
          borderRadius: AppRadii.pillAll,
          child: SizedBox(
            height: 10,
            child: Stack(
              fit: StackFit.expand,
              children: [
                ColoredBox(color: gs.surfaceRaised),
                if (fraction == null || verifying)
                  LinearProgressIndicator(backgroundColor: Colors.transparent, color: gs.accent, minHeight: 10)
                else
                  FractionallySizedBox(
                    alignment: Alignment.centerLeft,
                    widthFactor: fraction,
                    child: DecoratedBox(decoration: BoxDecoration(gradient: gs.trail)),
                  ),
              ],
            ),
          ),
        ),
        AppSpacing.gapMd,
        Row(
          children: [
            Text(
              verifying
                  ? '100%'
                  : percent == null
                      ? 'Starting…'
                      : '$percent%',
              style: gs.headline.copyWith(fontFeatures: const [FontFeature.tabularFigures()]),
            ),
            const Spacer(),
            if (p != null && !verifying)
              Text(
                p.total == null ? _mb(p.received) : '${_mb(p.received)} of ${_mb(p.total!)}',
                style: gs.bodySmall.copyWith(color: gs.textMuted, fontFeatures: const [FontFeature.tabularFigures()]),
              ),
          ],
        ),
        AppSpacing.gapSm,
        Text(
          verifying ? 'Making sure the file is complete and genuine.' : 'Keep GoalStream open. Android’s installer opens when the download finishes.',
          style: gs.bodySmall.copyWith(color: gs.textMuted),
        ),
      ],
    );
  }

  Widget _actions(GsTheme gs) {
    final secondary = TextButton.styleFrom(
      foregroundColor: gs.textMuted,
      minimumSize: const Size.fromHeight(44),
      textStyle: gs.label.copyWith(fontWeight: FontWeight.w700),
    );
    Widget later() => !_required ? TextButton(style: secondary, onPressed: _later, child: const Text('Later')) : const SizedBox.shrink();

    if (AppUpdater.fromPlayStore) {
      return Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          PrimaryButton(
            label: 'Update on Google Play',
            icon: Icons.shop_rounded,
            expand: true,
            onPressed: () => LinkService.openExternal(AppUpdater.playStoreUrl),
          ),
          later(),
        ],
      );
    }
    if (_needsInstallPermission) {
      return Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          PrimaryButton(label: 'Open settings', icon: Icons.settings_rounded, expand: true, onPressed: _openSettings),
          TextButton(style: secondary, onPressed: _retryAfterSettings, child: const Text("I've allowed it — install")),
        ],
      );
    }
    if (_reinstall && _phase == _Phase.offer) {
      return Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          PrimaryButton(label: 'Open download page', icon: Icons.open_in_new_rounded, expand: true, onPressed: _openDownloadPage),
          later(),
        ],
      );
    }
    switch (_phase) {
      case _Phase.offer:
        return Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            PrimaryButton(label: 'Update now', icon: Icons.system_update_rounded, expand: true, onPressed: _startDownload),
            later(),
          ],
        );
      case _Phase.downloading:
        // Always safe: nothing is installed. A required update just returns to its prompt.
        return TextButton(style: secondary, onPressed: () => _cancel?.cancel(), child: const Text('Cancel download'));
      case _Phase.verifying:
        return const SizedBox(height: 44);
      case _Phase.ready:
        return Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            PrimaryButton(label: 'Install', icon: Icons.install_mobile_rounded, expand: true, onPressed: _install),
            later(),
          ],
        );
      case _Phase.error:
        return Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            PrimaryButton(label: 'Try again', icon: Icons.refresh_rounded, expand: true, onPressed: _startDownload),
            later(),
          ],
        );
    }
  }

  static String _mb(int bytes) => '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB';
}

class _Header extends StatelessWidget {
  const _Header({required this.required, required this.info});
  final bool required;
  final AppUpdateInfo info;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return Container(
      padding: const EdgeInsets.fromLTRB(AppSpacing.xl, AppSpacing.xl, AppSpacing.xl, AppSpacing.lg + 2),
      decoration: BoxDecoration(
        gradient: required
            ? const LinearGradient(colors: [Color(0xFF7F1D1D), Color(0xFFB91C1C)], begin: Alignment.topLeft, end: Alignment.bottomRight)
            : gs.trail,
      ),
      child: Row(
        children: [
          Container(
            width: 50,
            height: 50,
            decoration: BoxDecoration(
              color: Colors.white.withValues(alpha: required ? 0.16 : 0.28),
              borderRadius: AppRadii.mdAll,
            ),
            child: Icon(
              required ? Icons.lock_clock_rounded : Icons.rocket_launch_rounded,
              color: required ? Colors.white : gs.onAccent,
              size: 26,
            ),
          ),
          AppSpacing.gapLg,
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  required ? 'Update required' : 'A new version is here',
                  style: gs.title.copyWith(color: required ? Colors.white : gs.onAccent, fontWeight: FontWeight.w900),
                ),
                const SizedBox(height: 2),
                Text(
                  'GoalStream ${info.versionName}',
                  style: gs.bodySmall.copyWith(
                    color: (required ? Colors.white : gs.onAccent).withValues(alpha: 0.8),
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _VersionRow extends StatelessWidget {
  const _VersionRow({required this.from, required this.to, this.size});
  final String from;
  final String to;
  final int? size;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    Widget chip(String label, String value, {bool highlight = false}) => Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(label, style: gs.overline.copyWith(color: gs.textMuted)),
            const SizedBox(height: 2),
            Text(value, style: gs.title.copyWith(color: highlight ? gs.accentStrong : gs.textPrimary, fontWeight: FontWeight.w800)),
          ],
        );
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.lg, vertical: AppSpacing.md),
      decoration: BoxDecoration(color: gs.surfaceSunken, borderRadius: AppRadii.mdAll, border: Border.all(color: gs.border)),
      child: Row(
        children: [
          chip('CURRENT', from),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
            child: Icon(Icons.arrow_forward_rounded, color: gs.accent, size: AppSizes.iconMd),
          ),
          chip('NEW', to, highlight: true),
          const Spacer(),
          if (size != null && size! > 0) Text('${(size! / (1024 * 1024)).toStringAsFixed(1)} MB', style: gs.bodySmall.copyWith(color: gs.textMuted)),
        ],
      ),
    );
  }
}

class _Message extends StatelessWidget {
  const _Message({required this.icon, required this.color, required this.title, required this.text});
  final IconData icon;
  final Color color;
  final String title;
  final String text;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Icon(icon, color: color),
            AppSpacing.gapMd,
            Expanded(child: Text(title, style: gs.subtitle)),
          ],
        ),
        AppSpacing.gapMd,
        Text(text, style: gs.body.copyWith(color: gs.textSecondary)),
      ],
    );
  }
}
