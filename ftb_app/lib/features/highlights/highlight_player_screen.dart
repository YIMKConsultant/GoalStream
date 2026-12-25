import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:wakelock_plus/wakelock_plus.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';
import 'package:webview_flutter_wkwebview/webview_flutter_wkwebview.dart';

import '../../core/config/app_config.dart';
import '../../core/theme/app_theme.dart';
import '../../shared/models/models.dart';
import '../../shared/widgets/detail_scaffold.dart';
import '../news/news_screen.dart' show newsAgo;
import 'highlight_widgets.dart';

/// One highlight playing inside the app — YouTube's embedded player in a web
/// view, like the website's player — with the rest of the list as "Up next".
///
/// Nothing here leaves the app: the page is served as the GoalStream website
/// (so YouTube sees a real site embedding it), any attempt to navigate the
/// page away (the YouTube logo, a suggested video) is refused, and the
/// moments where YouTube's player would point at YouTube — its end screen
/// and its error screen — are covered by the app's own "Watch again / Up
/// next" and "can't be played" panels. Fullscreen is the app's own: the
/// screen turns to landscape, as for live streams.
class HighlightPlayerScreen extends StatefulWidget {
  const HighlightPlayerScreen({super.key, required this.queue, required this.index, this.onUnplayable});

  /// The list the highlight was opened from; the ones after it are "Up next".
  final List<Highlight> queue;
  final int index;

  /// A video that turned out not to play here, so the list can drop it.
  final ValueChanged<String>? onUnplayable;

  static Future<void> open(BuildContext context, List<Highlight> queue, int index, {ValueChanged<String>? onUnplayable}) {
    return Navigator.of(context).push(MaterialPageRoute<void>(
      builder: (_) => HighlightPlayerScreen(queue: queue, index: index, onUnplayable: onUnplayable),
    ));
  }

  @override
  State<HighlightPlayerScreen> createState() => _HighlightPlayerScreenState();
}

enum _Status { loading, playing, ended, unplayable, failed }

class _HighlightPlayerScreenState extends State<HighlightPlayerScreen> {
  static const _channel = 'HighlightPlayer';
  static const _loadTimeout = Duration(seconds: 20);
  static final _videoId = RegExp(r'^[\w-]{11}$');

  final GlobalKey _videoKey = GlobalKey();
  late final WebViewController _web;
  late int _index;
  _Status _status = _Status.loading;
  bool _fullscreen = false;
  Timer? _timeout;
  final Set<String> _unplayable = {};

  Highlight get _item => widget.queue[_index];

  /// The website's address: the player page is loaded as if it were served
  /// from there, which is what YouTube's embedded player expects.
  static String get _origin => AppConfig.websiteUrl;

  @override
  void initState() {
    super.initState();
    _index = widget.index;
    WakelockPlus.enable().catchError((_) {});

    final PlatformWebViewControllerCreationParams params = WebViewPlatform.instance is WebKitWebViewPlatform
        ? WebKitWebViewControllerCreationParams(allowsInlineMediaPlayback: true, mediaTypesRequiringUserAction: const <PlaybackMediaTypes>{})
        : const PlatformWebViewControllerCreationParams();
    _web = WebViewController.fromPlatformCreationParams(params)
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(Colors.black)
      ..addJavaScriptChannel(_channel, onMessageReceived: (m) => _onPlayerEvent(m.message))
      ..setNavigationDelegate(NavigationDelegate(
        // The player page itself, and YouTube's frame inside it; never the page leaving for YouTube.
        onNavigationRequest: (r) =>
            !r.isMainFrame || r.url == 'about:blank' || r.url.startsWith(_origin) ? NavigationDecision.navigate : NavigationDecision.prevent,
      ));
    final platform = _web.platform;
    if (platform is AndroidWebViewController) {
      platform.setMediaPlaybackRequiresUserGesture(false);
    }
    _load();
  }

  @override
  void dispose() {
    _timeout?.cancel();
    WakelockPlus.disable().catchError((_) {});
    if (_fullscreen) _restoreSystemUi();
    super.dispose();
  }

  void _load() {
    final id = _item.id;
    _timeout?.cancel();
    setState(() => _status = _Status.loading);
    if (!_videoId.hasMatch(id)) {
      _markUnplayable();
      return;
    }
    _web.loadHtmlString(_page(id), baseUrl: '$_origin/');
    _timeout = Timer(_loadTimeout, () {
      if (mounted && _status == _Status.loading) setState(() => _status = _Status.failed);
    });
  }

  void _onPlayerEvent(String message) {
    final Object? event;
    try {
      event = jsonDecode(message);
    } catch (_) {
      return;
    }
    if (event is! Map || !mounted) return;
    switch (event['e']) {
      case 'ready':
        _timeout?.cancel();
        if (_status == _Status.loading) setState(() => _status = _Status.playing);
      case 'state':
        // YouTube's player states: 0 ended, 1 playing.
        if (event['v'] == 0) setState(() => _status = _Status.ended);
        if (event['v'] == 1 && _status != _Status.playing) setState(() => _status = _Status.playing);
      case 'error':
        _markUnplayable();
      case 'apiError':
        _timeout?.cancel();
        setState(() => _status = _Status.failed);
    }
  }

  void _markUnplayable() {
    _timeout?.cancel();
    _unplayable.add(_item.id);
    widget.onUnplayable?.call(_item.id);
    setState(() => _status = _Status.unplayable);
  }

  /// The highlights after this one, without any that failed to play.
  List<int> get _upNext => [
        for (var i = _index + 1; i < widget.queue.length; i++)
          if (!_unplayable.contains(widget.queue[i].id)) i,
      ];

  void _playAt(int index) {
    HapticFeedback.selectionClick();
    setState(() => _index = index);
    _load();
  }

  void _replay() {
    _web.runJavaScript('replay()').catchError((_) {});
    setState(() => _status = _Status.playing);
  }

  void _setFullscreen(bool on) {
    setState(() => _fullscreen = on);
    if (on) {
      SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
      SystemChrome.setPreferredOrientations([DeviceOrientation.landscapeLeft, DeviceOrientation.landscapeRight]);
    } else {
      _restoreSystemUi();
    }
  }

  /// Back to the normal app: portrait, system bars visible.
  void _restoreSystemUi() {
    SystemChrome.setPreferredOrientations([DeviceOrientation.portraitUp]);
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
  }

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    // One video widget, moved (not rebuilt) between the two layouts, so the
    // video keeps playing when fullscreen is toggled.
    final video = KeyedSubtree(
      key: _videoKey,
      child: AspectRatio(
        aspectRatio: 16 / 9,
        child: ColoredBox(
          color: Colors.black,
          child: Stack(
            fit: StackFit.expand,
            children: [
              WebViewWidget(controller: _web),
              if (_status == _Status.loading)
                Stack(fit: StackFit.expand, children: [
                  HighlightThumbnail(item: _item),
                  const ColoredBox(color: Color(0x99000000)),
                  Center(child: CircularProgressIndicator(color: gs.accent)),
                ]),
              if (_status == _Status.ended)
                _EndedPanel(next: _upNext.isEmpty ? null : widget.queue[_upNext.first], onReplay: _replay, onNext: () => _playAt(_upNext.first)),
              if (_status == _Status.unplayable || _status == _Status.failed)
                _ProblemPanel(
                  failed: _status == _Status.failed,
                  onRetry: _load,
                  onNext: _upNext.isEmpty ? null : () => _playAt(_upNext.first),
                ),
            ],
          ),
        ),
      ),
    );

    return PopScope(
      canPop: !_fullscreen,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop && _fullscreen) _setFullscreen(false);
      },
      child: _fullscreen ? _fullscreenLayout(video) : _portraitLayout(context, video),
    );
  }

  Widget _fullscreenLayout(Widget video) {
    return Scaffold(
      backgroundColor: Colors.black,
      body: Row(
        children: [
          SizedBox(
            width: 56,
            child: Align(
              alignment: Alignment.topCenter,
              child: Padding(
                padding: const EdgeInsets.only(top: AppSpacing.sm),
                child: IconButton(
                  tooltip: 'Exit full screen',
                  onPressed: () => _setFullscreen(false),
                  icon: const Icon(Icons.fullscreen_exit_rounded, color: Colors.white, size: 28),
                ),
              ),
            ),
          ),
          Expanded(child: Center(child: video)),
          const SizedBox(width: 56),
        ],
      ),
    );
  }

  Widget _portraitLayout(BuildContext context, Widget video) {
    final gs = context.gs;
    final item = _item;
    final when = newsAgo(item.publishedAt);
    final upNext = _upNext;
    return DetailScaffold(
      title: 'Match highlights',
      subtitle: item.competition,
      body: ListView(
        padding: EdgeInsets.only(bottom: AppSpacing.xxl + MediaQuery.paddingOf(context).bottom),
        children: [
          video,
          Padding(
            padding: const EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.md, AppSpacing.screen, 0),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    CompetitionBadge(logo: item.logo, size: 20),
                    const SizedBox(width: 8),
                    Flexible(
                      child: Text(item.competition,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: gs.caption.copyWith(color: gs.accentStrong, fontWeight: FontWeight.w800)),
                    ),
                    Text('  ·  ${item.channel}', style: gs.caption),
                  ],
                ),
                const SizedBox(height: AppSpacing.sm),
                Text(item.title, style: gs.subtitle.copyWith(color: gs.textPrimary, fontWeight: FontWeight.w800, height: 1.3)),
                if (when.isNotEmpty) ...[
                  const SizedBox(height: 4),
                  Text(when, style: gs.caption),
                ],
                const SizedBox(height: AppSpacing.md),
                OutlinedButton.icon(
                  onPressed: _status == _Status.playing || _status == _Status.ended ? () => _setFullscreen(true) : null,
                  icon: const Icon(Icons.fullscreen_rounded, size: 20),
                  label: const Text('Full screen'),
                ),
              ],
            ),
          ),
          if (upNext.isNotEmpty) ...[
            Padding(
              padding: const EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.xl, AppSpacing.screen, AppSpacing.sm),
              child: Text('UP NEXT', style: gs.overline.copyWith(color: gs.textMuted, fontWeight: FontWeight.w800, letterSpacing: 1)),
            ),
            for (final i in upNext.take(20)) _UpNextRow(item: widget.queue[i], onTap: () => _playAt(i)),
          ],
        ],
      ),
    );
  }

  /// The player page: YouTube's IFrame player API, reporting to the app over
  /// [_channel]. YouTube's own fullscreen button is hidden (fs: 0) — the app
  /// has its own.
  String _page(String id) => '''
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>html,body{margin:0;padding:0;width:100%;height:100%;background:#000;overflow:hidden}#player{position:fixed;top:0;left:0;width:100%;height:100%}</style>
</head>
<body>
<div id="player"></div>
<script>
function send(m){try{$_channel.postMessage(JSON.stringify(m));}catch(e){}}
var player;
function onYouTubeIframeAPIReady(){
  player=new YT.Player('player',{
    width:'100%',height:'100%',videoId:${jsonEncode(id)},
    host:'https://www.youtube-nocookie.com',
    playerVars:{autoplay:1,playsinline:1,rel:0,fs:0,iv_load_policy:3,origin:${jsonEncode(_origin)}},
    events:{
      onReady:function(e){send({e:'ready'});e.target.playVideo();},
      onStateChange:function(e){send({e:'state',v:e.data});},
      onError:function(e){send({e:'error',v:e.data});}
    }
  });
}
function replay(){if(player){player.seekTo(0,true);player.playVideo();}}
</script>
<script src="https://www.youtube.com/iframe_api" onerror="send({e:'apiError'})"></script>
</body>
</html>
''';
}

/// Over YouTube's end screen of suggested videos: watch again, or the next highlight.
class _EndedPanel extends StatelessWidget {
  const _EndedPanel({required this.next, required this.onReplay, required this.onNext});
  final Highlight? next;
  final VoidCallback onReplay;
  final VoidCallback onNext;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final next = this.next;
    return ColoredBox(
      color: const Color(0xEB000000),
      child: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(AppSpacing.md),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              _PanelButton(icon: Icons.replay_rounded, label: 'Watch again', onTap: onReplay),
              if (next != null) ...[
                const SizedBox(height: AppSpacing.md),
                ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 360),
                  child: Material(
                    color: Colors.white.withValues(alpha: 0.08),
                    borderRadius: AppRadii.smAll,
                    child: InkWell(
                      onTap: onNext,
                      borderRadius: AppRadii.smAll,
                      child: Padding(
                        padding: const EdgeInsets.all(6),
                        child: Row(
                          children: [
                            SizedBox(
                              width: 96,
                              child: ClipRRect(
                                borderRadius: BorderRadius.circular(6),
                                child: AspectRatio(
                                  aspectRatio: 16 / 9,
                                  child: Stack(fit: StackFit.expand, children: [
                                    HighlightThumbnail(item: next),
                                    const ColoredBox(color: Color(0x4D000000)),
                                    const Center(child: Icon(Icons.play_arrow_rounded, color: Colors.white, size: 26)),
                                  ]),
                                ),
                              ),
                            ),
                            const SizedBox(width: AppSpacing.sm),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text('UP NEXT', style: gs.overline.copyWith(color: gs.accentStrong, fontWeight: FontWeight.w800, letterSpacing: 1)),
                                  const SizedBox(height: 2),
                                  Text(next.title,
                                      maxLines: 2,
                                      overflow: TextOverflow.ellipsis,
                                      style: gs.caption.copyWith(color: Colors.white, fontWeight: FontWeight.w700)),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// Instead of YouTube's error screen: the video can't play here (or the
/// player didn't load), with the next highlight or a retry.
class _ProblemPanel extends StatelessWidget {
  const _ProblemPanel({required this.failed, required this.onRetry, required this.onNext});
  final bool failed;
  final VoidCallback onRetry;
  final VoidCallback? onNext;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return ColoredBox(
      color: gs.surfaceSunken,
      child: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(AppSpacing.md),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(failed ? Icons.cloud_off_rounded : Icons.videocam_off_rounded, color: gs.textFaint, size: 30),
              const SizedBox(height: AppSpacing.sm),
              Text(
                failed ? 'The video could not be loaded' : 'This highlight can\'t be played right now',
                textAlign: TextAlign.center,
                style: gs.bodySmall.copyWith(color: gs.textPrimary, fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 4),
              Text(
                failed ? 'Check your connection and try again.' : 'It may have been removed by its owner.',
                textAlign: TextAlign.center,
                style: gs.caption,
              ),
              const SizedBox(height: AppSpacing.md),
              Wrap(
                spacing: AppSpacing.sm,
                alignment: WrapAlignment.center,
                children: [
                  if (failed) _PanelButton(icon: Icons.refresh_rounded, label: 'Try again', onTap: onRetry),
                  if (onNext != null) _PanelButton(icon: Icons.skip_next_rounded, label: 'Next highlight', onTap: onNext!),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _PanelButton extends StatelessWidget {
  const _PanelButton({required this.icon, required this.label, required this.onTap});
  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return OutlinedButton.icon(
      onPressed: onTap,
      style: OutlinedButton.styleFrom(foregroundColor: Colors.white, side: const BorderSide(color: Colors.white38)),
      icon: Icon(icon, size: 18),
      label: Text(label),
    );
  }
}

class _UpNextRow extends StatelessWidget {
  const _UpNextRow({required this.item, required this.onTap});
  final Highlight item;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final when = newsAgo(item.publishedAt);
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: AppSpacing.screen, vertical: AppSpacing.sm),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SizedBox(
              width: 128,
              child: ClipRRect(
                borderRadius: AppRadii.smAll,
                child: AspectRatio(aspectRatio: 16 / 9, child: HighlightThumbnail(item: item)),
              ),
            ),
            const SizedBox(width: AppSpacing.md),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(item.title,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: gs.bodySmall.copyWith(color: gs.textPrimary, fontWeight: FontWeight.w700, height: 1.3)),
                  const SizedBox(height: 4),
                  Row(
                    children: [
                      CompetitionBadge(logo: item.logo, size: 14),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          when.isEmpty ? item.competition : '${item.competition}  ·  $when',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: gs.caption,
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
