import 'json_utils.dart';

/// A device signed in to the account (`GET /api/auth/sessions`).
class DeviceSession {
  const DeviceSession({
    required this.id,
    required this.client,
    required this.current,
    this.userAgent,
    this.country,
    this.createdAt,
    this.lastUsedAt,
  });

  final String id;

  /// `web` or `mobile`.
  final String client;
  final bool current;
  final String? userAgent;
  final String? country;
  final DateTime? createdAt;
  final DateTime? lastUsedAt;

  bool get isApp => client == 'mobile';

  /// "GoalStream app", "Chrome on Windows"…
  String get deviceName {
    if (isApp) return 'GoalStream app';
    final ua = userAgent ?? '';
    if (ua.isEmpty) return 'Browser';
    final browser = ua.contains('Edg/')
        ? 'Edge'
        : ua.contains('OPR/')
            ? 'Opera'
            : ua.contains('Chrome/')
                ? 'Chrome'
                : ua.contains('Firefox/')
                    ? 'Firefox'
                    : ua.contains('Safari/')
                        ? 'Safari'
                        : 'Browser';
    final os = ua.contains('Windows')
        ? 'Windows'
        : ua.contains('Android')
            ? 'Android'
            : (ua.contains('iPhone') || ua.contains('iPad'))
                ? 'iOS'
                : ua.contains('Mac OS X')
                    ? 'macOS'
                    : ua.contains('Linux')
                        ? 'Linux'
                        : '';
    return os.isEmpty ? browser : '$browser on $os';
  }

  bool get isPhone => isApp || RegExp(r'Android|iPhone|iPad').hasMatch(userAgent ?? '');

  factory DeviceSession.fromJson(Map<String, dynamic> j) => DeviceSession(
        id: Json.str(j['id']),
        client: Json.str(j['client'], 'web'),
        current: Json.boolean(j['current']),
        userAgent: Json.strOrNull(j['user_agent']),
        country: Json.strOrNull(j['country']),
        createdAt: DateTime.tryParse(Json.str(j['created_at']))?.toLocal(),
        lastUsedAt: DateTime.tryParse(Json.str(j['last_used_at']))?.toLocal(),
      );
}

/// Topics of the contact form — the same list as the website.
const ticketCategories = <String, String>{
  'general': 'General question',
  'account': 'My account',
  'streaming': 'Streams & playback',
  'scores': 'Scores & match data',
  'billing': 'Plans & billing',
  'bug': 'Something is broken',
  'other': 'Other',
};

/// A support request sent from the profile (`/api/me/tickets`).
class Ticket {
  const Ticket({
    required this.id,
    required this.subject,
    required this.category,
    required this.status,
    required this.unread,
    required this.preview,
    this.createdAt,
    this.lastMessageAt,
    this.messages = const [],
  });

  final int id;
  final String subject;
  final String category;

  /// open · answered · resolved · closed
  final String status;

  /// Support replied and this user has not opened it since.
  final bool unread;
  final String preview;
  final DateTime? createdAt;
  final DateTime? lastMessageAt;

  /// Filled only when one ticket is fetched with its conversation.
  final List<TicketMessage> messages;

  bool get done => status == 'resolved' || status == 'closed';
  String get categoryLabel => ticketCategories[category] ?? 'Other';

  /// The status as the user reads it.
  String get statusLabel => switch (status) {
        'open' => 'Waiting for support',
        'answered' => 'Replied',
        'resolved' => 'Resolved',
        'closed' => 'Closed',
        _ => status,
      };

  factory Ticket.fromJson(Map<String, dynamic> j) => Ticket(
        id: Json.integer(j['id']),
        subject: Json.str(j['subject']),
        category: Json.str(j['category'], 'general'),
        status: Json.str(j['status'], 'open'),
        unread: Json.boolean(j['unread']),
        preview: Json.str(j['preview']),
        createdAt: DateTime.tryParse(Json.str(j['created_at']))?.toLocal(),
        lastMessageAt: DateTime.tryParse(Json.str(j['last_message_at']))?.toLocal(),
        messages: Json.list(j['messages'], TicketMessage.fromJson),
      );
}

class TicketMessage {
  const TicketMessage({required this.id, required this.fromSupport, required this.author, required this.body, this.createdAt});

  final int id;
  final bool fromSupport;
  final String author;
  final String body;
  final DateTime? createdAt;

  factory TicketMessage.fromJson(Map<String, dynamic> j) => TicketMessage(
        id: Json.integer(j['id']),
        fromSupport: Json.str(j['author_role']) == 'admin',
        author: Json.str(j['author'], 'Support'),
        body: Json.str(j['body']),
        createdAt: DateTime.tryParse(Json.str(j['created_at']))?.toLocal(),
      );
}
