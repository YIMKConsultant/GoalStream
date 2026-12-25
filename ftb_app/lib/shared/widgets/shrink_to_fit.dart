import 'package:flutter/widgets.dart';

/// Keeps a centre block (score, kickoff time) within [maxWidth] and scales it
/// down when it would not fit — on a narrow phone or with a large system text
/// size — instead of squeezing the team names next to it off the row.
class ShrinkToFit extends StatelessWidget {
  const ShrinkToFit({super.key, required this.maxWidth, required this.child, this.alignment = Alignment.center});

  final double maxWidth;
  final Widget child;
  final AlignmentGeometry alignment;

  @override
  Widget build(BuildContext context) => ConstrainedBox(
        constraints: BoxConstraints(maxWidth: maxWidth),
        child: FittedBox(fit: BoxFit.scaleDown, alignment: alignment, child: child),
      );
}
