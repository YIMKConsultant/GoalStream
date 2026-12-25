import 'package:flutter/material.dart';

import '../../core/theme/app_theme.dart';
import 'ad_slot.dart';
import 'news_ticker.dart';

/// Scaffold for pushed pages: back button, title, optional actions, the
/// breaking-news bar, and a body that already clears the system bars. The every-screen ad banner sits
/// at the foot unless [showAd] is false (account forms).
class DetailScaffold extends StatelessWidget {
  const DetailScaffold({super.key, required this.title, required this.body, this.actions, this.subtitle, this.showAd = true});

  final String title;
  final String? subtitle;
  final List<Widget>? actions;
  final Widget body;
  final bool showAd;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return Scaffold(
      backgroundColor: gs.background,
      appBar: AppBar(
        titleSpacing: 0,
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: gs.subtitle),
            if (subtitle != null) Text(subtitle!, maxLines: 1, overflow: TextOverflow.ellipsis, style: gs.caption),
          ],
        ),
        actions: [...?actions, const SizedBox(width: AppSpacing.xs)],
      ),
      body: Column(children: [const NewsTicker(), Expanded(child: body)]),
      bottomNavigationBar: showAd ? const PageBannerAd(safeArea: true) : null,
    );
  }
}
