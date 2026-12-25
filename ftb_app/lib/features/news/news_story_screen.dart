import 'package:flutter/material.dart';

import '../../core/routing/app_nav.dart';
import '../../core/services/link_service.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/date_format.dart';
import '../../shared/models/models.dart';
import '../../shared/widgets/app_card.dart';
import '../../shared/widgets/detail_scaffold.dart';
import '../../shared/widgets/primary_button.dart';
import 'news_screen.dart';

/// One news story, read inside the app: picture, headline, source, time and an
/// excerpt of the story, then a button to the full article on the
/// publisher's site (in the browser) and more headlines. Mirrors the
/// website's /news/:id.
class NewsStoryScreen extends StatelessWidget {
  const NewsStoryScreen({super.key, required this.item, required this.all});

  final NewsItem item;
  final List<NewsItem> all;

  /// Same source first, then the newest of the rest.
  List<NewsItem> get _more {
    final others = all.where((n) => n.id != item.id);
    return [
      ...others.where((n) => n.source == item.source).take(4),
      ...others.where((n) => n.source != item.source),
    ].take(8).toList();
  }

  Future<void> _openOriginal(BuildContext context) async {
    final messenger = ScaffoldMessenger.of(context);
    if (!await LinkService.openExternal(item.url)) {
      messenger.showSnackBar(const SnackBar(content: Text('Could not open the article.')));
    }
  }

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final text = item.body.isNotEmpty ? item.body : item.summary;
    final paragraphs = text.split(RegExp(r'\n{2,}')).where((p) => p.trim().isNotEmpty).toList();
    final more = _more;
    final when = newsAgo(item.publishedAt);

    return DetailScaffold(
      title: item.source,
      subtitle: item.publishedAt == null ? null : DateFmt.dateTime(item.publishedAt),
      body: ListView(
        padding: EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.md, AppSpacing.screen, AppSpacing.xxl + MediaQuery.paddingOf(context).bottom),
        children: [
          if (item.image != null) ...[
            ClipRRect(
              borderRadius: AppRadii.mdAll,
              child: AspectRatio(aspectRatio: 16 / 9, child: NewsPicture(url: item.image)),
            ),
            AppSpacing.gapLg,
          ],
          Text.rich(
            TextSpan(children: [
              TextSpan(text: item.source, style: gs.caption.copyWith(color: gs.accentStrong, fontWeight: FontWeight.w800)),
              if (when.isNotEmpty) TextSpan(text: '  ·  $when', style: gs.caption),
            ]),
          ),
          AppSpacing.gapSm,
          Text(item.title, style: gs.title.copyWith(fontWeight: FontWeight.w800, height: 1.25)),
          AppSpacing.gapLg,
          for (final (i, p) in paragraphs.indexed) ...[
            Text(
              p,
              style: i == 0
                  ? gs.body.copyWith(color: gs.textPrimary, fontWeight: FontWeight.w600, height: 1.5)
                  : gs.body.copyWith(height: 1.55),
            ),
            AppSpacing.gapMd,
          ],
          AppSpacing.gapSm,
          PrimaryButton(
            label: 'Read the original article',
            icon: Icons.open_in_new_rounded,
            expand: true,
            onPressed: () => _openOriginal(context),
          ),
          AppSpacing.gapSm,
          Center(child: Text('The full story on ${item.source}', style: gs.caption)),
          if (more.isNotEmpty) ...[
            AppSpacing.gapLg,
            Text('More news', style: gs.subtitle.copyWith(fontWeight: FontWeight.w800)),
            AppSpacing.gapMd,
            for (final n in more) _MoreRow(item: n, onTap: () => AppNav.openNewsStory(context, n, all)),
          ],
        ],
      ),
    );
  }
}

class _MoreRow extends StatelessWidget {
  const _MoreRow({required this.item, required this.onTap});
  final NewsItem item;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return AppCard(
      margin: const EdgeInsets.only(bottom: AppSpacing.sm),
      padding: const EdgeInsets.all(AppSpacing.md),
      onTap: onTap,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          ClipRRect(
            borderRadius: AppRadii.smAll,
            child: SizedBox(width: 96, height: 64, child: NewsPicture(url: item.image)),
          ),
          AppSpacing.gapMd,
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                NewsMeta(item: item),
                const SizedBox(height: 6),
                Text(item.title,
                    maxLines: 3,
                    overflow: TextOverflow.ellipsis,
                    style: gs.bodySmall.copyWith(color: gs.textPrimary, fontWeight: FontWeight.w700, height: 1.3)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
