import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/network/api_exception.dart';
import '../../core/network/goalstream_api.dart';
import '../../core/routing/app_nav.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/date_format.dart';
import '../../shared/models/models.dart';
import '../../shared/widgets/app_card.dart';
import '../../shared/widgets/detail_scaffold.dart';
import '../../shared/widgets/form_error_banner.dart';
import '../../shared/widgets/primary_button.dart';
import '../../shared/widgets/skeleton.dart';
import 'ticket_status.dart';

/// Me → Help & support: send a message to the team, and see your requests.
/// The same requests as on the website's profile page; replies arrive here
/// and by email.
class SupportScreen extends StatefulWidget {
  const SupportScreen({super.key});

  @override
  State<SupportScreen> createState() => _SupportScreenState();
}

class _SupportScreenState extends State<SupportScreen> {
  static const _messageMin = 10;
  static const _messageMax = 5000;

  final _form = GlobalKey<FormState>();
  final _subject = TextEditingController();
  final _message = TextEditingController();
  String _category = 'general';
  bool _busy = false;
  String? _error;
  List<Ticket>? _tickets;

  @override
  void initState() {
    super.initState();
    _message.addListener(() => setState(() {}));
    _load();
  }

  @override
  void dispose() {
    _subject.dispose();
    _message.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final list = await context.read<GoalStreamApi>().tickets();
      if (mounted) setState(() => _tickets = list);
    } catch (_) {
      if (mounted) setState(() => _tickets ??= const []);
    }
  }

  Future<void> _send() async {
    setState(() => _error = null);
    if (_busy || !(_form.currentState?.validate() ?? false)) return;
    FocusScope.of(context).unfocus();
    final api = context.read<GoalStreamApi>();
    setState(() => _busy = true);
    try {
      final t = await api.openTicket(subject: _subject.text.trim(), category: _category, message: _message.text.trim());
      if (!mounted) return;
      _subject.clear();
      _message.clear();
      setState(() => _category = 'general');
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text("Sent — request #${t.id}. We'll reply here and by email.")));
      await AppNav.openTicket(context, t.id);
      await _load();
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } catch (_) {
      if (mounted) setState(() => _error = 'Something went wrong. Try again.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final tickets = _tickets;
    return DetailScaffold(
      title: 'Help & support',
      showAd: false,
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.md, AppSpacing.screen, AppSpacing.bottomSafe),
          children: [
            Text('Questions, a stream that won’t play, or account help — write to us.', style: gs.bodySmall),
            AppSpacing.gapLg,
            Form(
              key: _form,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  DropdownButtonFormField<String>(
                    initialValue: _category,
                    isExpanded: true,
                    decoration: const InputDecoration(labelText: 'Topic', prefixIcon: Icon(Icons.label_outline_rounded)),
                    items: [
                      for (final e in ticketCategories.entries)
                        DropdownMenuItem(value: e.key, child: Text(e.value, maxLines: 1, overflow: TextOverflow.ellipsis)),
                    ],
                    onChanged: (v) => setState(() => _category = v ?? 'general'),
                  ),
                  AppSpacing.gapMd,
                  TextFormField(
                    controller: _subject,
                    maxLength: 150,
                    textInputAction: TextInputAction.next,
                    decoration: const InputDecoration(labelText: 'Subject', hintText: 'e.g. Stream keeps buffering'),
                    validator: (v) => (v ?? '').trim().length < 3 ? 'Add a short subject' : null,
                  ),
                  AppSpacing.gapSm,
                  TextFormField(
                    controller: _message,
                    minLines: 4,
                    maxLines: 8,
                    maxLength: _messageMax,
                    textCapitalization: TextCapitalization.sentences,
                    decoration: const InputDecoration(
                      labelText: 'Message',
                      alignLabelWithHint: true,
                      hintText: 'Which match, which phone, and what you saw.',
                    ),
                    validator: (v) => (v ?? '').trim().length < _messageMin ? 'Please write at least $_messageMin characters' : null,
                  ),
                  if (_error != null) ...[AppSpacing.gapSm, FormErrorBanner(message: _error!)],
                  AppSpacing.gapMd,
                  PrimaryButton(label: 'Send message', icon: Icons.send_rounded, loading: _busy, expand: true, onPressed: _send),
                ],
              ),
            ),
            AppSpacing.gapXxl,
            Text('MY REQUESTS', style: gs.overline.copyWith(color: gs.textMuted)),
            AppSpacing.gapSm,
            if (tickets == null)
              for (var i = 0; i < 2; i++) const Padding(padding: EdgeInsets.only(bottom: AppSpacing.sm), child: Skeleton(height: 60))
            else if (tickets.isEmpty)
              Text('No requests yet.', style: gs.bodySmall.copyWith(color: gs.textMuted))
            else
              for (final t in tickets)
                AppCard(
                  margin: const EdgeInsets.only(bottom: AppSpacing.sm),
                  onTap: () async {
                    await AppNav.openTicket(context, t.id);
                    await _load();
                  },
                  child: Row(
                    children: [
                      SizedBox(
                        width: 10,
                        child: t.unread ? Icon(Icons.circle, size: 8, color: gs.accent, semanticLabel: 'New reply') : null,
                      ),
                      AppSpacing.gapSm,
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              t.subject,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: gs.subtitle.copyWith(fontWeight: t.unread ? FontWeight.w800 : FontWeight.w600),
                            ),
                            AppSpacing.gapXs,
                            Text('#${t.id} · ${DateFmt.dateTime(t.lastMessageAt)} · ${t.preview}',
                                maxLines: 1, overflow: TextOverflow.ellipsis, style: gs.caption),
                          ],
                        ),
                      ),
                      AppSpacing.gapSm,
                      TicketStatusPill(ticket: t),
                    ],
                  ),
                ),
          ],
        ),
      ),
    );
  }
}
