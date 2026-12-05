import 'package:flutter/material.dart';

/// Plays a short pop each time [value] goes up, so the cashier sees that a tap
/// landed (an item added to the cart). Going down or staying put does nothing.
class Bump extends StatefulWidget {
  const Bump({super.key, required this.value, required this.child, this.scale = 1.25});

  final int value;
  final Widget child;

  /// Peak scale of the pop.
  final double scale;

  @override
  State<Bump> createState() => _BumpState();
}

class _BumpState extends State<Bump> with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: bumpDuration,
  );
  late final Animation<double> _scale = bumpScale(_controller, widget.scale);

  @override
  void didUpdateWidget(covariant Bump old) {
    super.didUpdateWidget(old);
    if (widget.value > old.value) _controller.forward(from: 0);
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ScaleTransition(scale: _scale, child: widget.child);
}

const bumpDuration = Duration(milliseconds: 320);

/// 1 → [peak] → 1, quick out and a softer settle.
Animation<double> bumpScale(AnimationController controller, double peak) => TweenSequence<double>([
  TweenSequenceItem(
    tween: Tween<double>(begin: 1, end: peak).chain(CurveTween(curve: Curves.easeOut)),
    weight: 35,
  ),
  TweenSequenceItem(
    tween: Tween<double>(begin: peak, end: 1).chain(CurveTween(curve: Curves.easeInOut)),
    weight: 65,
  ),
]).animate(controller);
