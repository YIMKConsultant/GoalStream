import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/network/api_exception.dart';
import '../../core/network/goalstream_api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/date_format.dart';
import '../../shared/models/models.dart';
import '../../shared/widgets/detail_scaffold.dart';
import '../../shared/widgets/empty_state.dart';
import '../../shared/widgets/primary_button.dart';
import '../../shared/widgets/shrink_to_fit.dart';
import 'ticket_status.dart';

/// One support request: the conversation, a reply box, and "My issue is
/// solved". Replying to a closed request reopens it.
class TicketScreen extends StatefulWidget {
  const TicketScreen({super.key, required this.ticketId});

  final int ticketId;

  @override
  State<TicketScreen> createState() => _TicketScreenState();
}

class _TicketScreenState extends State<TicketScreen> {
  final _reply = TextEditingController();
  final _scroll = ScrollController();
  Ticket? _t;
  String? _error;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _reply.addListener(() => setState(() {}));
    _load();
  }

  @override
  void dispose() {
    _reply.dispose();
    _scroll.dispose();
    super.dispose();
  }

  void _toEnd() => WidgetsBinding.instance.addPostFrameCallback((_) {
        if (_scroll.hasClients) _scroll.animateTo(_scroll.position.maxScrollExtent, duration: AppMotion.normal, curve: AppMotion.curve);
      });

  Future<void> _load() async {
    try {
      final t = await context.read<GoalStreamApi>().ticket(widget.ticketId);
      if (!mounted) return;
      setState(() {
        _t = t;
        _error = null;
      });
      _toEnd();
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } catch (_) {
      if (mounted) setState(() => _error = 'Could not load this request.');
    }
  }

  Future<void> _run(Future<Ticket> Function(GoalStreamApi api) action, {String? done}) async {
    final api = context.read<GoalStreamApi>();
    final messenger = ScaffoldMessenger.of(context);
    setState(() => _busy = true);
    try {
      final t = await action(api);
      if (!mounted) return;
      setState(() => _t = t);
      if (done != null) messenger.showSnackBar(SnackBar(content: Text(done)));
      _toEnd();
    } on ApiException catch (e) {
      messenger.showSnackBar(SnackBar(content: Text(e.message)));
    } catch (_) {
      messenger.showSnackBar(const SnackBar(content: Text('Something went wrong. Try again.')));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _send() async {
    final text = _reply.text.trim();
    if (text.length < 10) return;
    FocusScope.of(context).unfocus();
    await _run((api) => api.replyTicket(widget.ticketId, text));
    if (mounted && _t?.messages.isNotEmpty == true) _reply.clear();
  }

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final t = _t;
    if (t == null) {
      return DetailScaffold(
        title: 'Request #${widget.ticketId}',
        showAd: false,
        body: _error == null
            ? const Center(child: CircularProgressIndicator())
            : EmptyState(icon: Icons.cloud_off_rounded, title: 'Could not load', message: _error, primaryLabel: 'Try again', onPrimary: _load),
      );
    }
    return DetailScaffold(
      title: t.subject,
      subtitle: '#${t.id} · ${t.categoryLabel}',
      showAd: false,
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.sm, AppSpacing.screen, 0),
            child: Row(
              children: [
                TicketStatusPill(ticket: t),
                AppSpacing.gapSm,
                if (!t.done)
                  // Shrinks with a large text size instead of overflowing the row.
                  Expanded(
                    child: ShrinkToFit(
                      maxWidth: 240,
                      alignment: Alignment.centerRight,
                      child: TextButton.icon(
                        onPressed: _busy ? null : () => _run((api) => api.closeTicket(t.id), done: 'Closed — reply any time to reopen it'),
                        icon: const Icon(Icons.check_circle_outline_rounded, size: AppSizes.iconSm),
                        label: const Text('My issue is solved'),
                      ),
                    ),
                  ),
              ],
            ),
          ),
          Expanded(
            child: ListView.builder(
              controller: _scroll,
              padding: const EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.md, AppSpacing.screen, AppSpacing.md),
              itemCount: t.messages.length,
              itemBuilder: (_, i) => _Bubble(message: t.messages[i]),
            ),
          ),
          SafeArea(
            top: false,
            child: Container(
              padding: const EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.sm, AppSpacing.sm, AppSpacing.sm),
              decoration: BoxDecoration(color: gs.surface, border: Border(top: BorderSide(color: gs.border))),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Expanded(
                    child: TextField(
                      controller: _reply,
                      minLines: 1,
                      maxLines: 5,
                      maxLength: 5000,
                      textCapitalization: TextCapitalization.sentences,
                      decoration: InputDecoration(
                        hintText: t.done ? 'Write to reopen this request…' : 'Write a reply…',
                        counterText: '',
                        isDense: true,
                      ),
                    ),
                  ),
                  AppSpacing.gapSm,
                  PrimaryButton(
                    label: 'Send',
                    icon: Icons.send_rounded,
                    compact: true,
                    loading: _busy,
                    onPressed: _reply.text.trim().length >= 10 ? _send : null,
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _Bubble extends StatelessWidget {
  const _Bubble({required this.message});

  final TicketMessage message;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final mine = !message.fromSupport;
    return Align(
      alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * 0.82),
        child: Container(
          margin: const EdgeInsets.only(bottom: AppSpacing.sm),
          padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md, vertical: AppSpacing.sm),
          decoration: BoxDecoration(
            color: mine ? gs.accentSoft : gs.surfaceRaised,
            border: Border.all(color: mine ? gs.accent.withValues(alpha: 0.3) : gs.border),
            borderRadius: BorderRadius.only(
              topLeft: const Radius.circular(AppRadii.lg),
              topRight: const Radius.circular(AppRadii.lg),
              bottomLeft: Radius.circular(mine ? AppRadii.lg : 4),
              bottomRight: Radius.circular(mine ? 4 : AppRadii.lg),
            ),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('${mine ? 'You' : message.author} · ${DateFmt.dateTime(message.createdAt)}', style: gs.caption),
              AppSpacing.gapXs,
              SelectableText(message.body, style: gs.body),
            ],
          ),
        ),
      ),
    );
  }
}
