import 'package:flutter/material.dart';

import '../../../core/theme/app_theme.dart';
import '../../../shared/models/stream_link.dart';
import '../../../shared/widgets/chip_bar.dart';

/// "3 servers" + one chip per stream, horizontally scrollable.
class ServerSelector extends StatelessWidget {
  const ServerSelector({super.key, required this.streams, required this.selected, required this.onSelected});

  final List<StreamLink> streams;
  final int selected;
  final ValueChanged<int> onSelected;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Icon(Icons.dns_rounded, size: AppSizes.iconSm, color: gs.accent),
            const SizedBox(width: 6),
            Text(
              '${streams.length} ${streams.length == 1 ? 'SERVER' : 'SERVERS'}',
              style: gs.overline.copyWith(color: gs.textMuted),
            ),
          ],
        ),
        AppSpacing.gapSm,
        ChipBar<int>(
          padding: EdgeInsets.zero,
          selected: selected,
          onSelected: onSelected,
          items: [
            for (var i = 0; i < streams.length; i++)
              ChipItem(
                value: i,
                label: '${streams[i].name.isEmpty ? 'Server ${i + 1}' : streams[i].name} · ${streams[i].quality}',
              ),
          ],
        ),
      ],
    );
  }
}
