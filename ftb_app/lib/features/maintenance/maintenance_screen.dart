import 'package:flutter/material.dart';

import '../../core/utils/date_format.dart';
import '../../shared/models/models.dart';
import '../../shared/widgets/app_logo.dart';

/// Full-screen page shown over the whole app while maintenance mode is on —
/// the same page the website shows. Black, white and red; the logo large and
/// centred; nothing moves. It goes away by itself when maintenance ends.
class MaintenanceScreen extends StatelessWidget {
  const MaintenanceScreen({super.key, required this.info, this.onCheckAgain});

  final MaintenanceInfo info;
  final VoidCallback? onCheckAgain;

  static const _red = Color(0xFFDC2626);

  @override
  Widget build(BuildContext context) {
    final width = MediaQuery.sizeOf(context).width;
    final ends = info.endsAt;
    final until = DateFmt.timeUntil(ends);
    return Scaffold(
      backgroundColor: Colors.black,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 36),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 520),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  AppLogo.stacked(height: (width * 0.55).clamp(150, 240)),
                  const SizedBox(height: 28),
                  Container(
                    width: 64,
                    height: 64,
                    decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: _red, width: 2)),
                    child: const Icon(Icons.build_rounded, color: _red, size: 30, semanticLabel: 'Maintenance'),
                  ),
                  const SizedBox(height: 26),
                  const Text(
                    'We’ll Be Back Soon',
                    textAlign: TextAlign.center,
                    style: TextStyle(color: Colors.white, fontSize: 34, height: 1.1, fontWeight: FontWeight.w900, letterSpacing: -0.5),
                  ),
                  const SizedBox(height: 18),
                  Container(width: 56, height: 4, decoration: BoxDecoration(color: _red, borderRadius: BorderRadius.circular(2))),
                  const SizedBox(height: 22),
                  Text(
                    info.message,
                    textAlign: TextAlign.center,
                    style: const TextStyle(color: Color(0xCCFFFFFF), fontSize: 16, height: 1.5),
                  ),
                  if (ends != null) ...[
                    const SizedBox(height: 30),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 14),
                      decoration: BoxDecoration(
                        border: Border.all(color: const Color(0x26FFFFFF)),
                        borderRadius: BorderRadius.circular(16),
                      ),
                      child: Column(
                        children: [
                          const Text(
                            'ESTIMATED RETURN',
                            style: TextStyle(color: _red, fontSize: 12, fontWeight: FontWeight.w800, letterSpacing: 2),
                          ),
                          const SizedBox(height: 6),
                          Text(
                            DateFmt.dateTime(ends),
                            textAlign: TextAlign.center,
                            style: const TextStyle(color: Colors.white, fontSize: 18, fontWeight: FontWeight.w700),
                          ),
                          if (until != null && ends.isAfter(DateTime.now())) ...[
                            const SizedBox(height: 2),
                            Text(until, style: const TextStyle(color: Color(0x99FFFFFF), fontSize: 14)),
                          ],
                        ],
                      ),
                    ),
                  ],
                  const SizedBox(height: 34),
                  const Text(
                    'The app reopens by itself as soon as we’re back.',
                    textAlign: TextAlign.center,
                    style: TextStyle(color: Color(0x8CFFFFFF), fontSize: 13),
                  ),
                  if (onCheckAgain != null)
                    TextButton(
                      onPressed: onCheckAgain,
                      style: TextButton.styleFrom(foregroundColor: Colors.white),
                      child: const Text('Check again'),
                    ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
