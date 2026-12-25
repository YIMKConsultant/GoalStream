import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/network/goalstream_api.dart';
import '../../core/routing/app_nav.dart';
import '../../core/theme/app_theme.dart';
import '../../shared/models/models.dart';
import '../../shared/widgets/ad_slot.dart';
import '../../shared/widgets/app_card.dart';
import '../../shared/widgets/count_pill.dart';
import '../../shared/widgets/empty_state.dart';
import '../../shared/widgets/league_badge.dart';
import '../../shared/widgets/match_rows_card.dart';
import '../../shared/widgets/search_field.dart';
import '../../shared/widgets/section_header.dart';
import '../../shared/widgets/skeleton.dart';
import '../../shared/widgets/team_crest.dart';
import '../../shared/widgets/news_ticker.dart';

/// Unified search over matches, teams and competitions (`/api/search`),
/// searching as you type.
class SearchScreen extends StatefulWidget {
  const SearchScreen({super.key, this.initialQuery});

  final String? initialQuery;

  @override
  State<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends State<SearchScreen> {
  late final TextEditingController _c = TextEditingController(text: widget.initialQuery ?? '');
  Timer? _debounce;
  SearchResults? _results;
  String _term = '';
  bool _loading = false;
  int _seq = 0;

  @override
  void initState() {
    super.initState();
    if (_c.text.trim().isNotEmpty) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _run(_c.text));
    }
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _c.dispose();
    super.dispose();
  }

  void _onChanged(String v) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 350), () => _run(v));
  }

  Future<void> _run(String v) async {
    final term = v.trim();
    final seq = ++_seq;
    if (term.isEmpty) {
      setState(() {
        _term = '';
        _results = null;
        _loading = false;
      });
      return;
    }
    setState(() {
      _term = term;
      _loading = true;
    });
    SearchResults r;
    try {
      r = await context.read<GoalStreamApi>().search(term);
    } catch (_) {
      r = SearchResults.empty;
    }
    if (!mounted || seq != _seq) return;
    setState(() {
      _results = r;
      _loading = false;
    });
  }

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return Scaffold(
      backgroundColor: gs.background,
      appBar: AppBar(
        titleSpacing: 0,
        title: Padding(
          padding: const EdgeInsets.only(right: AppSpacing.screen),
          child: SearchField(
            controller: _c,
            autofocus: widget.initialQuery == null,
            hint: 'Teams, leagues, countries…',
            onChanged: _onChanged,
            onSubmitted: _run,
          ),
        ),
      ),
      body: Column(children: [const NewsTicker(), Expanded(child: _body(gs))]),
      bottomNavigationBar: const PageBannerAd(safeArea: true),
    );
  }

  Widget _body(GsTheme gs) {
    if (_term.isEmpty) {
      return Padding(
        padding: const EdgeInsets.all(AppSpacing.screen),
        child: Text('Type a team, competition or country.', style: gs.bodySmall.copyWith(color: gs.textMuted)),
      );
    }
    if (_loading && _results == null) {
      return const Padding(padding: EdgeInsets.only(top: AppSpacing.lg), child: MatchListSkeleton(count: 6));
    }
    final r = _results ?? SearchResults.empty;
    if (r.isEmpty) {
      return ListView(
        children: [
          AppSpacing.gapXl,
          EmptyState(
            icon: Icons.search_off_rounded,
            title: 'Nothing found for “$_term”',
            message: 'Try a shorter name, or browse the leagues instead.',
          ),
        ],
      );
    }
    return ListView(
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      padding: const EdgeInsets.only(bottom: AppSpacing.huge),
      children: [
        if (_loading) LinearProgressIndicator(minHeight: 2, backgroundColor: gs.background),
        if (r.leagues.isNotEmpty) ...[
          SectionHeader(title: 'Leagues', icon: Icons.emoji_events_outlined, trailing: CountPill('${r.leagues.length}')),
          for (final l in r.leagues)
            AppCard(
              margin: const EdgeInsets.fromLTRB(AppSpacing.screen, 0, AppSpacing.screen, AppSpacing.sm),
              padding: const EdgeInsets.all(AppSpacing.md),
              onTap: () => AppNav.openLeague(context, l.id),
              child: Row(
                children: [
                  LeagueBadge(logo: l.logo, country: l.country, size: LeagueBadgeSize.sm),
                  AppSpacing.gapMd,
                  Expanded(child: Text(l.name, style: gs.subtitle.copyWith(fontSize: 14), maxLines: 1, overflow: TextOverflow.ellipsis)),
                  Text('${l.country} · ${l.upcomingMatches} upcoming', style: gs.caption),
                ],
              ),
            ),
        ],
        if (r.teams.isNotEmpty) ...[
          SectionHeader(title: 'Teams', icon: Icons.shield_outlined, trailing: CountPill('${r.teams.length}')),
          for (final t in r.teams)
            AppCard(
              margin: const EdgeInsets.fromLTRB(AppSpacing.screen, 0, AppSpacing.screen, AppSpacing.sm),
              padding: const EdgeInsets.all(AppSpacing.md),
              onTap: () => AppNav.openTeam(context, t.id),
              child: Row(
                children: [
                  TeamCrest(team: t, size: AppSizes.crestSm),
                  AppSpacing.gapMd,
                  Expanded(child: Text(t.name, style: gs.subtitle.copyWith(fontSize: 14), maxLines: 1, overflow: TextOverflow.ellipsis)),
                  Flexible(child: Text(t.leagueName, style: gs.caption, maxLines: 1, overflow: TextOverflow.ellipsis)),
                ],
              ),
            ),
        ],
        if (r.matches.isNotEmpty) ...[
          SectionHeader(title: 'Matches', icon: Icons.sports_soccer_rounded, trailing: CountPill('${r.matches.length}')),
          MatchRowsCard(matches: r.matches, showLeague: true),
        ],
      ],
    );
  }
}
