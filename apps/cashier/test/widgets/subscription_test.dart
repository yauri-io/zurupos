// SPEC §19.3: the staff picker's notice while the subscription is unpaid, the
// full-screen notice while paused or ended, and a PIN refused at the boundary.
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:zurupos_cashier/api/api_error.dart';
import 'package:zurupos_cashier/api/models.dart';

import '../support/harness.dart';

void main() {
  test('parses the subscription, and treats an unknown status as open', () {
    expect(
      Subscription.fromJson({'status': 'past_due', 'coverage_end': '2026-12-24'}).status,
      SubscriptionStatus.pastDue,
    );
    expect(Subscription.fromJson({'status': 'paused'}).closed, isTrue);
    expect(Subscription.fromJson({'status': 'ended'}).closed, isTrue);
    expect(Subscription.fromJson({'status': 'free', 'coverage_end': null}).closed, isFalse);
    expect(Subscription.fromJson({'status': 'something_new'}).closed, isFalse);
    expect(Subscription.fromJson(null).status, SubscriptionStatus.unknown);
  });

  testWidgets('trial: no notice on the staff picker', (tester) async {
    final h = Harness();
    await h.pump(tester);
    expect(find.byKey(const Key('subscription-past-due')), findsNothing);
    expect(find.byKey(const Key('subscription-closed')), findsNothing);
    expect(find.byKey(const Key('staff-u-kasir')), findsOneWidget);
    await h.dispose(tester);
  });

  testWidgets('past due: a small notice on the staff picker, and sign-in still works', (tester) async {
    final h = Harness()..api.subscription = {'status': 'past_due', 'coverage_end': '2026-12-01'};
    await h.pump(tester);
    expect(find.text('Langganan kedai belum dibayar. Beri tahu pemilik.'), findsOneWidget);
    await h.signIn(tester, 'u-kasir', '4826');
    // The order screen, which customers can see, carries no notice.
    expect(find.byKey(const Key('pay')), findsOneWidget);
    expect(find.textContaining('belum dibayar'), findsNothing);
    await h.dispose(tester);
  });

  testWidgets('paused: a full-screen notice instead of the staff', (tester) async {
    final h = Harness()..api.subscription = {'status': 'paused', 'coverage_end': '2026-11-20'};
    await h.pump(tester);
    expect(find.byKey(const Key('subscription-closed')), findsOneWidget);
    expect(find.text('Layanan dijeda. Pemilik bisa membayar di dasbor.'), findsOneWidget);
    expect(find.byKey(const Key('staff-u-kasir')), findsNothing);
    await h.dispose(tester);
  });

  testWidgets('ended: the ended notice', (tester) async {
    final h = Harness()..api.subscription = {'status': 'ended', 'coverage_end': '2026-09-01'};
    await h.pump(tester);
    expect(find.text('Langganan berakhir'), findsOneWidget);
    expect(find.byKey(const Key('staff-u-kasir')), findsNothing);
    await h.dispose(tester);
  });

  testWidgets('a PIN refused because the shop just paused closes the pad and shows why', (tester) async {
    final h = Harness();
    await h.pump(tester);
    h.api.subscription = {'status': 'paused', 'coverage_end': '2026-11-20'};
    h.api.pinErrors.add(const ApiException('SUBSCRIPTION_PAUSED', status: 403));
    await h.signIn(tester, 'u-kasir', '4826');
    expect(find.byKey(const Key('pin-submit')), findsNothing);
    expect(find.byKey(const Key('subscription-closed')), findsOneWidget);
    await h.dispose(tester);
  });

  testWidgets('pairing a paused shop says so, not "wrong password"', (tester) async {
    final h = Harness(deviceToken: null);
    h.api.pairErrors.add(const ApiException('SUBSCRIPTION_PAUSED', status: 403));
    await h.pump(tester);
    await tester.enterText(find.byKey(const Key('pair-email')), 'dina@kopi.test');
    await tester.enterText(find.byKey(const Key('pair-password')), 'kopi-susu-aren-2026');
    await tester.enterText(find.byKey(const Key('pair-device')), 'Kasir depan');
    await tester.tap(find.byKey(const Key('pair-submit')));
    await tester.pumpAndSettle();
    expect(find.text('Layanan dijeda. Pemilik bisa membayar di dasbor.'), findsOneWidget);
    expect(find.textContaining('Email atau kata sandi salah'), findsNothing);
    expect(await h.tokens.read(), isNull);
    await h.dispose(tester);
  });
}
