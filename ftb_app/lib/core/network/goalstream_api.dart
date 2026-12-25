import '../../shared/models/json_utils.dart';
import '../../shared/models/models.dart';
import 'api_client.dart';

/// Every backend endpoint a regular user needs — and nothing admin-only.
class GoalStreamApi {
  GoalStreamApi(this._client);

  final ApiClient _client;

  // ── Feed (public) ───────────────────────────────────────────────────────

  Future<ApiStatus> status() async => ApiStatus.fromJson(Json.map(await _client.get('/status')));

  /// Whether the platform is in maintenance mode — the same answer the website gets.
  Future<MaintenanceInfo> maintenance() async => MaintenanceInfo.fromJson(Json.map(await _client.get('/maintenance')));

  /// `status`: live | upcoming | all.
  Future<List<Fixture>> matches({String? status, String? league, String? search}) async {
    final data = await _client.get('/matches', query: {'status': status, 'league': league, 'search': search});
    return Json.list(data, Fixture.fromJson);
  }

  Future<Fixture> match(String id) async => Fixture.fromJson(Json.map(await _client.get('/matches/${Uri.encodeComponent(id)}')));

  /// The stream links — this takes one of today's watch slots on the server
  /// (reopening a match already opened today is free). Throws an
  /// [ApiException] with `isDailyLimit` / `isWatchBlocked` when refused.
  Future<List<StreamLink>> streams(String matchId) async {
    final data = await _client.get('/matches/${Uri.encodeComponent(matchId)}/streams');
    return Json.list(data, StreamLink.fromJson);
  }

  /// Football headlines (RSS, gathered and cached by the server). [limit]
  /// keeps the newest n; [brief] leaves out the story text (the ticker's list).
  Future<NewsFeed> news({int? limit, bool brief = false}) async => NewsFeed.fromJson(Json.map(
      await _client.get('/news', query: {'limit': limit?.toString(), 'brief': brief ? '1' : null})));

  /// The last seven days of match highlights (official channels on YouTube).
  Future<HighlightFeed> highlights() async => HighlightFeed.fromJson(Json.map(await _client.get('/highlights')));

  // ── Ads (FTB's own — no ad network) ─────────────────────────────────────

  /// The running campaigns for this viewer, by placement. Signed-in users send
  /// their token, so ad-free roles get an empty answer.
  Future<AdConfig> ads() async => AdConfig.fromJson(Json.map(await _client.get('/ads', query: {'platform': 'app'})));

  /// Ads that were on screen; the server ignores repeats and unknown ads.
  Future<void> reportAdImpressions(List<({int id, String placement})> items) async {
    await _client.post('/ads/impressions', {
      'platform': 'app',
      'items': [
        for (final i in items) {'id': i.id, 'placement': i.placement}
      ],
    });
  }

  // ── Daily watch limit ───────────────────────────────────────────────────

  Future<WatchQuota> quota() async => WatchQuota.fromJson(Json.map(await _client.get('/watch/quota')));

  /// Player heartbeat; returns the viewing-session id to send next time.
  Future<int?> ping(String matchId, int seconds, {int? sessionId}) async {
    final data = await _client.post('/watch/ping', {
      'match_id': matchId,
      'seconds': seconds,
      if (sessionId != null) 'session_id': sessionId,
    });
    return data is Map ? Json.intOrNull(data['session_id']) ?? sessionId : sessionId;
  }

  Future<List<League>> leagues() async => Json.list(await _client.get('/leagues'), League.fromJson);

  Future<List<Team>> teams({String? league}) async => Json.list(await _client.get('/teams', query: {'league': league}), Team.fromJson);

  Future<SearchResults> search(String q) async => SearchResults.fromJson(Json.map(await _client.get('/search', query: {'q': q})));

  // ── Accounts ────────────────────────────────────────────────────────────

  Future<({String token, User user})> login(String username, String password) async =>
      _session(await _client.post('/auth/login', {'username': username, 'password': password}));

  /// Sign-up step 1: checks the username / email and emails a 6-digit code.
  /// Throws [ApiException] with code `EMAIL_TAKEN` / `USERNAME_TAKEN` / `OTP_COOLDOWN`.
  Future<OtpSent> signupStart(String username, String email, String password) async =>
      OtpSent.fromJson(Json.map(await _client.post('/auth/signup/start', {'username': username, 'email': email, 'password': password})));

  /// Sign-up step 2: the code is right → the account is created and signed in.
  Future<({String token, User user})> signupVerify(String email, String code) async =>
      _session(await _client.post('/auth/signup/verify', {'email': email, 'code': code}));

  /// Forgot password step 1: emails a code. The answer is the same whether or not an account uses the email.
  Future<OtpSent> forgotPassword(String email) async => OtpSent.fromJson(Json.map(await _client.post('/auth/password/forgot', {'email': email})));

  /// Step 2: the code is right → a short-lived token for choosing the new password.
  Future<String> verifyResetCode(String email, String code) async =>
      Json.str(Json.map(await _client.post('/auth/password/verify', {'email': email, 'code': code}))['reset_token']);

  /// Step 3: set the new password (signs the account out everywhere).
  Future<void> resetPassword(String email, String resetToken, String password, String confirm) async {
    await _client.post('/auth/password/reset', {
      'email': email,
      'reset_token': resetToken,
      'new_password': password,
      'confirm_password': confirm,
    });
  }

  Future<User> me() async => User.fromJson(Json.map(await _client.get('/auth/me')));

  Future<void> changePassword(String current, String next) async {
    await _client.post('/auth/change-password', {'current_password': current, 'new_password': next});
  }

  /// End this device's session on the server.
  Future<void> logout() async {
    await _client.post('/auth/logout');
  }

  // ── Profile (signed in) — the same as the website's profile page ───────

  /// Delete the account for good (password required). Signs out every
  /// device; favourites and support tickets go with it.
  Future<void> deleteAccount(String password) async {
    await _client.post('/me/delete', {'password': password});
  }

  /// Rename (letters, numbers, dot, dash and underscore).
  Future<User> updateUsername(String username) async => User.fromJson(Json.map(await _client.patch('/me/profile', {'username': username})));

  /// Change email, step 1: needs the current password; emails a code to the NEW address.
  Future<OtpSent> emailChangeStart(String email, String password) async =>
      OtpSent.fromJson(Json.map(await _client.post('/me/email/start', {'email': email, 'password': password})));

  /// Step 2: the code from that email. The old address is told afterwards.
  Future<User> emailChangeVerify(String email, String code) async =>
      User.fromJson(Json.map(await _client.post('/me/email/verify', {'email': email, 'code': code})));

  Future<List<DeviceSession>> sessions() async => Json.list(await _client.get('/auth/sessions'), DeviceSession.fromJson);

  Future<void> revokeSession(String id) async {
    await _client.delete('/auth/sessions/${Uri.encodeComponent(id)}');
  }

  /// Sign out every other device; returns how many were signed out.
  Future<int> revokeOtherSessions() async => Json.integer(Json.map(await _client.post('/auth/logout-all'))['ended']);

  // ── Help & support (signed in) ─────────────────────────────────────────

  Future<List<Ticket>> tickets() async => Json.list(await _client.get('/me/tickets'), Ticket.fromJson);

  Future<int> unreadTickets() async => Json.integer(Json.map(await _client.get('/me/tickets/unread'))['unread']);

  Future<Ticket> ticket(int id) async => Ticket.fromJson(Json.map(await _client.get('/me/tickets/$id')));

  Future<Ticket> openTicket({required String subject, required String category, required String message}) async =>
      Ticket.fromJson(Json.map(await _client.post('/me/tickets', {'subject': subject, 'category': category, 'message': message})));

  Future<Ticket> replyTicket(int id, String message) async =>
      Ticket.fromJson(Json.map(await _client.post('/me/tickets/$id/messages', {'message': message})));

  Future<Ticket> closeTicket(int id) async => Ticket.fromJson(Json.map(await _client.post('/me/tickets/$id/close')));

  // ── Favourites (signed in) — shared with the website ──────────────────

  /// Merge this device's favourites into the account; returns the full list.
  Future<List<String>> syncFavorites(List<String> ids) async {
    final data = await _client.post('/me/favorites/sync', {'favorites': ids});
    if (data is! List) return ids;
    return [
      for (final f in data)
        if (f is Map && f['match_id'] != null) f['match_id'].toString()
    ];
  }

  Future<void> addFavorite(String matchId, {String? label, String? league, DateTime? kickoff}) async {
    await _client.put('/me/favorites/${Uri.encodeComponent(matchId)}', {
      if (label != null) 'match_label': label,
      if (league != null) 'league': league,
      if (kickoff != null) 'kickoff_at': kickoff.toUtc().toIso8601String(),
    });
  }

  Future<void> removeFavorite(String matchId) async {
    await _client.delete('/me/favorites/${Uri.encodeComponent(matchId)}');
  }

  Future<void> clearFavorites() async {
    await _client.delete('/me/favorites');
  }

  ({String token, User user}) _session(dynamic data) {
    final j = Json.map(data);
    return (token: Json.str(j['access_token']), user: User.fromJson(Json.map(j['user'])));
  }
}
