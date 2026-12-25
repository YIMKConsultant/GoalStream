/// Local date/time formatting without extra dependencies.
abstract final class DateFmt {
  static const _months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  static const _weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  static String _two(int n) => n.toString().padLeft(2, '0');

  /// "19:30"
  static String time(DateTime? d) => d == null ? 'TBD' : '${_two(d.hour)}:${_two(d.minute)}';

  /// "08 Aug"
  static String shortDate(DateTime? d) => d == null ? '' : '${_two(d.day)} ${_months[d.month - 1]}';

  /// "Wed, Sep 16 · 19:30"
  static String dateTime(DateTime? d) => d == null ? 'Date TBC' : '${_weekdays[d.weekday - 1]}, ${_months[d.month - 1]} ${d.day} · ${time(d)}';

  /// "Wed 16 Sep"
  static String weekdayDate(DateTime d) => '${_weekdays[d.weekday - 1]} ${_two(d.day)} ${_months[d.month - 1]}';

  static bool sameDay(DateTime a, DateTime b) => a.year == b.year && a.month == b.month && a.day == b.day;

  static bool isToday(DateTime? d) => d != null && sameDay(d, DateTime.now());

  /// "Today", "Tomorrow" or "Thu 18 Sep".
  static String dayLabel(DateTime? d) {
    if (d == null) return 'Date TBC';
    final now = DateTime.now();
    if (sameDay(d, now)) return 'Today';
    if (sameDay(d, now.add(const Duration(days: 1)))) return 'Tomorrow';
    if (sameDay(d, now.subtract(const Duration(days: 1)))) return 'Yesterday';
    return weekdayDate(d);
  }

  /// Sortable key for the calendar day ("2026-09-25").
  static String dayKey(DateTime? d) => d == null ? '9999-99-99' : '${d.year}-${_two(d.month)}-${_two(d.day)}';

  /// "in 25 min" / "in 3 h 10 m" / "in 2 days" / "kicking off".
  static String? timeUntil(DateTime? d) {
    if (d == null) return null;
    final mins = d.difference(DateTime.now()).inSeconds / 60;
    final m = mins.round();
    if (m <= 0) return 'kicking off';
    if (m < 60) return 'in $m min';
    final h = m ~/ 60;
    final rest = m % 60;
    if (h >= 48) return 'in ${(h / 24).round()} days';
    return rest > 0 ? 'in $h h $rest m' : 'in $h h';
  }

  /// "5 min ago" style, for "last updated".
  static String ago(DateTime? d) {
    if (d == null) return 'never';
    final s = DateTime.now().difference(d).inSeconds;
    if (s < 45) return 'just now';
    if (s < 3600) return '${(s / 60).round()} min ago';
    if (s < 86400) return '${(s / 3600).round()} h ago';
    return shortDate(d);
  }
}
