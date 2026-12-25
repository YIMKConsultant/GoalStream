import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../../core/theme/app_theme.dart';

/// Six boxes for a 6-digit email code.
///
/// One hidden text field does the typing (so paste and the keyboard's
/// "code from email" suggestion work); the boxes only draw it. Tapping any
/// box opens the keyboard.
class OtpInput extends StatefulWidget {
  const OtpInput({
    super.key,
    required this.controller,
    this.onCompleted,
    this.enabled = true,
    this.hasError = false,
    this.autofocus = true,
  });

  final TextEditingController controller;
  final ValueChanged<String>? onCompleted;
  final bool enabled;
  final bool hasError;
  final bool autofocus;

  @override
  State<OtpInput> createState() => _OtpInputState();
}

class _OtpInputState extends State<OtpInput> {
  static const _length = 6;
  final _focus = FocusNode();

  @override
  void initState() {
    super.initState();
    widget.controller.addListener(_changed);
    _focus.addListener(_changed);
  }

  @override
  void didUpdateWidget(OtpInput old) {
    super.didUpdateWidget(old);
    if (old.controller != widget.controller) {
      old.controller.removeListener(_changed);
      widget.controller.addListener(_changed);
    }
  }

  @override
  void dispose() {
    widget.controller.removeListener(_changed);
    _focus.dispose();
    super.dispose();
  }

  void _changed() {
    if (mounted) setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final text = widget.controller.text;
    final active = _focus.hasFocus ? text.length.clamp(0, _length - 1) : -1;

    final boxes = Row(
      children: [
        for (var i = 0; i < _length; i++) ...[
          if (i > 0) const SizedBox(width: AppSpacing.sm),
          Expanded(
            child: AnimatedContainer(
              duration: AppMotion.fast,
              height: 58,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: gs.surfaceSunken,
                borderRadius: AppRadii.mdAll,
                border: Border.all(
                  width: i == active ? 2 : 1,
                  color: widget.hasError
                      ? gs.danger.withValues(alpha: 0.8)
                      : i == active
                          ? gs.accent
                          : i < text.length
                              ? gs.accent.withValues(alpha: 0.55)
                              : gs.borderStrong,
                ),
              ),
              child: Text(
                i < text.length ? text[i] : '',
                style: gs.headline.copyWith(
                  fontFeatures: const [FontFeature.tabularFigures()],
                  color: widget.enabled ? gs.textPrimary : gs.textMuted,
                ),
              ),
            ),
          ),
        ],
      ],
    );

    return Semantics(
      label: '6-digit code',
      child: Stack(
        children: [
          boxes,
          // The real input lies invisibly over the boxes: tapping anywhere
          // opens the keyboard, and paste / "code from email" autofill work.
          Positioned.fill(
            child: Opacity(
              opacity: 0,
              child: TextField(
                controller: widget.controller,
                focusNode: _focus,
                autofocus: widget.autofocus,
                enabled: widget.enabled,
                keyboardType: TextInputType.number,
                autofillHints: const [AutofillHints.oneTimeCode],
                inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(_length)],
                showCursor: false,
                enableInteractiveSelection: false,
                style: const TextStyle(color: Colors.transparent),
                decoration: const InputDecoration.collapsed(hintText: ''),
                onChanged: (v) {
                  if (v.length == _length) widget.onCompleted?.call(v);
                },
              ),
            ),
          ),
        ],
      ),
    );
  }
}
