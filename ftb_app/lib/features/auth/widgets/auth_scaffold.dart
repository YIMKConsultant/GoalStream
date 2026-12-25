import 'package:flutter/material.dart';

import '../../../core/theme/app_theme.dart';
import '../../../shared/widgets/app_logo.dart';
import '../../../shared/widgets/news_ticker.dart';

/// Shared layout of the sign-in and sign-up screens: the breaking-news bar,
/// stacked logo, title, a form card, and a footer line.
class AuthScaffold extends StatelessWidget {
  const AuthScaffold({super.key, required this.title, required this.subtitle, required this.form, this.footer});

  final String title;
  final String subtitle;
  final Widget form;
  final Widget? footer;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return Scaffold(
      backgroundColor: gs.background,
      appBar: AppBar(
        backgroundColor: Colors.transparent,
        bottom: const PreferredSize(preferredSize: Size.fromHeight(NewsTicker.height), child: NewsTicker()),
      ),
      extendBodyBehindAppBar: true,
      body: Stack(
        children: [
          Positioned(
            top: -120,
            left: -80,
            right: -80,
            child: Container(
              height: 320,
              decoration: BoxDecoration(gradient: gs.trailSoft, shape: BoxShape.circle),
            ),
          ),
          SafeArea(
            child: Center(
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(AppSpacing.xl, AppSpacing.huge, AppSpacing.xl, AppSpacing.xxxl),
                keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 440),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const Center(child: AppLogo.stacked(height: 130)),
                      AppSpacing.gapXl,
                      Text(title, textAlign: TextAlign.center, style: gs.headline),
                      AppSpacing.gapXs,
                      Text(subtitle, textAlign: TextAlign.center, style: gs.bodySmall.copyWith(color: gs.textMuted)),
                      AppSpacing.gapXl,
                      Container(
                        padding: const EdgeInsets.all(AppSpacing.xl),
                        decoration: BoxDecoration(
                          color: gs.surface,
                          borderRadius: AppRadii.lgAll,
                          border: Border.all(color: gs.border),
                        ),
                        child: form,
                      ),
                      if (footer != null) ...[AppSpacing.gapLg, footer!],
                    ],
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
