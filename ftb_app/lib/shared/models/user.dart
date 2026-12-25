import 'dart:convert';

import 'json_utils.dart';

/// A GoalStream account as `/api/auth` returns it.
///
/// Roles: `user` (free), `superuser` (paid) and `admin`. The role decides the
/// daily watch limit. The mobile app never offers anything admin-only.
class User {
  const User({
    required this.id,
    required this.username,
    required this.email,
    required this.isActive,
    required this.isAdmin,
    required this.isSuperuser,
    this.createdAt,
    this.lastLoginAt,
  });

  final int id;
  final String username;
  final String email;
  final bool isActive;
  final bool isAdmin;
  final bool isSuperuser;
  final DateTime? createdAt;
  final DateTime? lastLoginAt;

  String get initial => username.isEmpty ? '?' : username.substring(0, 1).toUpperCase();

  /// `admin`, `superuser` or `user`.
  String get role => isAdmin ? 'admin' : (isSuperuser ? 'superuser' : 'user');

  /// What the Me tab shows under the name.
  String get roleLabel => isAdmin ? 'Admin' : (isSuperuser ? 'Superuser' : 'User');

  factory User.fromJson(Map<String, dynamic> j) {
    final roleName = Json.strOrNull(j['role']);
    return User(
      id: Json.integer(j['id']),
      username: Json.str(j['username']),
      email: Json.str(j['email']),
      isActive: Json.boolean(j['is_active'], true),
      isAdmin: roleName != null ? roleName == 'admin' : Json.boolean(j['is_admin']),
      isSuperuser: roleName != null ? roleName == 'superuser' : Json.boolean(j['is_superuser']),
      createdAt: DateTime.tryParse(Json.str(j['created_at']))?.toLocal(),
      lastLoginAt: DateTime.tryParse(Json.str(j['last_login_at']))?.toLocal(),
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'role': role,
        'username': username,
        'email': email,
        'is_active': isActive,
        'is_admin': isAdmin,
        'is_superuser': isSuperuser,
        'created_at': createdAt?.toUtc().toIso8601String(),
        'last_login_at': lastLoginAt?.toUtc().toIso8601String(),
      };

  String encode() => jsonEncode(toJson());

  static User? decode(String? raw) {
    if (raw == null || raw.isEmpty) return null;
    try {
      return User.fromJson(Json.map(jsonDecode(raw)));
    } catch (_) {
      return null;
    }
  }
}
