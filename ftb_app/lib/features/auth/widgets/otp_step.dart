import 'dart:async';

import 'package:flutter/material.dart';

import '../../../core/theme/app_theme.dart';
import '../../../shared/widgets/form_error_banner.dart';
import '../../../shared/widgets/primary_button.dart';
import 'otp_input.dart';
import '../../../shared/widgets/shrink_to_fit.dart';

/// "Enter the code we emailed you": six boxes, a live countdown (2 minutes),
/// Resend once it runs out, and a way back to change the email.
class OtpStep extends StatefulWidget {
  const OtpStep({
    super.key,
    required this.email,
    required this.expiresAt,
    required this.ttlSeconds,
    required this.onVerify,
    required this.onResend,
    required this.onBack,
    this.error,
    this.busy = false,
    this.resending = false,
    this.submitLabel = 'Verify',
  });

  final String email;
  final DateTime expiresAt;
  final int ttlSeconds;
  final ValueChanged<String> onVerify;
  final VoidCallback onResend;
  final VoidCallback onBack;
  final String? error;
  final bool busy;
  final bool resending;
  final String submitLabel;

  @override
  State<OtpStep> createState() => _OtpStepState();
}

class _OtpStepState extends State<OtpStep> {
  final _code = TextEditingController();
  Timer? _tick;
  int _left = 0;
  int _round = 0;

  @override
  void initState() {
    super.initState();
    _code.addListener(() => setState(() {}));
    _startTimer();
  }

  @override
  void didUpdateWidget(OtpStep old) {
    super.didUpdateWidget(old);
    // A fresh code, or a wrong one, clears the boxes.
    if (old.expiresAt != widget.expiresAt) {
      _code.clear();
      _round++;
      _startTimer();
    } else if (widget.error != null && widget.error != old.error) {
      _code.clear();
      _round++;
    }
  }

  void _startTimer() {
    _tick?.cancel();
    _update();
    _tick = Timer.periodic(const Duration(milliseconds: 250), (_) => _update());
  }

  void _update() {
    final left = widget.expiresAt.difference(DateTime.now()).inMilliseconds;
    final secs = left <= 0 ? 0 : (left / 1000).ceil();
    if (secs != _left && mounted) setState(() => _left = secs);
    if (secs == 0) _tick?.cancel();
  }

  @override
  void dispose() {
    _tick?.cancel();
    _code.dispose();
    super.dispose();
  }

  bool get _expired => _left == 0;

  void _submit([String? value]) {
    final code = value ?? _code.text;
    if (code.length == 6 && !_expired && !widget.busy) {
      FocusScope.of(context).unfocus();
      widget.onVerify(code);
    }
  }

  String get _mmss => '${_left ~/ 60}:${(_left % 60).toString().padLeft(2, '0')}';

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final warn = _left <= 30;
    final timerColor = _expired ? gs.danger : (warn ? gs.warning : gs.textSecondary);
    final progress = widget.ttlSeconds <= 0 ? 0.0 : (_left / widget.ttlSeconds).clamp(0.0, 1.0);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          padding: const EdgeInsets.all(AppSpacing.md),
          decoration: BoxDecoration(
            color: gs.accentSoft,
            borderRadius: AppRadii.smAll,
            border: Border.all(color: gs.accent.withValues(alpha: 0.3)),
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(Icons.mark_email_read_outlined, size: AppSizes.iconMd, color: gs.accentStrong),
              AppSpacing.gapSm,
              Expanded(
                child: Text.rich(
                  TextSpan(children: [
                    const TextSpan(text: 'We sent a 6-digit code to '),
                    TextSpan(text: widget.email, style: TextStyle(color: gs.textPrimary, fontWeight: FontWeight.w700)),
                    const TextSpan(text: '. Check your inbox (and spam).'),
                  ]),
                  style: gs.bodySmall.copyWith(color: gs.textSecondary),
                ),
              ),
            ],
          ),
        ),
        AppSpacing.gapLg,
        OtpInput(
          key: ValueKey(_round),
          controller: _code,
          enabled: !widget.busy && !_expired,
          hasError: widget.error != null,
          onCompleted: _submit,
        ),
        if (widget.error != null) ...[AppSpacing.gapMd, FormErrorBanner(message: widget.error!)],
        AppSpacing.gapLg,
        Row(
          children: [
            Icon(Icons.timer_outlined, size: AppSizes.iconSm, color: timerColor),
            AppSpacing.gapXs,
            Expanded(
              child: Text(
                _expired ? 'Code expired' : 'Expires in $_mmss',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: gs.label.copyWith(color: timerColor, fontFeatures: const [FontFeature.tabularFigures()]),
              ),
            ),
            // Shrinks on a narrow phone or with a large text size instead of overflowing.
            Flexible(
              child: ShrinkToFit(
                maxWidth: 200,
                alignment: Alignment.centerRight,
                child: TextButton.icon(
                  onPressed: _expired && !widget.resending ? widget.onResend : null,
                  icon: widget.resending
                      ? const SizedBox.square(dimension: 14, child: CircularProgressIndicator(strokeWidth: 2))
                      : const Icon(Icons.refresh_rounded, size: AppSizes.iconSm),
                  label: Text(widget.resending ? 'Sending…' : 'Resend code'),
                ),
              ),
            ),
          ],
        ),
        ClipRRect(
          borderRadius: BorderRadius.circular(AppRadii.pill),
          child: LinearProgressIndicator(
            value: progress,
            minHeight: 5,
            backgroundColor: gs.overlay,
            color: warn ? gs.warning : gs.accent,
          ),
        ),
        AppSpacing.gapXl,
        PrimaryButton(
          label: widget.submitLabel,
          icon: Icons.verified_rounded,
          loading: widget.busy,
          expand: true,
          onPressed: _code.text.length == 6 && !_expired ? _submit : null,
        ),
        AppSpacing.gapSm,
        TextButton(onPressed: widget.busy ? null : widget.onBack, child: const Text('Use a different email')),
      ],
    );
  }
}
