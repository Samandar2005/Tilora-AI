import 'dart:typed_data';

import '../json_reader.dart';

/// What the conversation is about. [code] is what the API understands, [thing] the picture.
enum CoachTopic {
  daily('daily_life', 'piyola'),
  introduction('introduction', 'bubbles'),
  work('work_it', 'laptop'),
  travel('travel_visa', 'plane'),
  dispatch('dispatch', 'truck'),
  exam('ielts_dtm', 'diploma');

  const CoachTopic(this.code, this.thing);
  final String code;
  final String thing;

  static CoachTopic? fromCode(String code) =>
      values.where((topic) => topic.code == code).firstOrNull;
}

/// A sound that came out differently.
class PinpointFix {
  const PinpointFix({required this.word, required this.wrongPart, required this.howToFix});

  final String word;
  final String wrongPart;
  final String howToFix;
}

/// Something said wrong, and how to say it.
class Correction {
  const Correction({required this.said, required this.correct, required this.why});

  factory Correction.fromJson(Map<String, Object?> json) =>
      Correction(said: json.text('said'), correct: json.text('correct'), why: json.text('why'));

  final String said;
  final String correct;
  final String why;
}

/// A voice made by the server.
class VoiceClip {
  const VoiceClip({required this.bytes, required this.mimeType, this.rate = 1});

  final Uint8List bytes;
  final String mimeType;

  /// How fast to play it: slower only when the server could not speak slowly itself.
  final double rate;
}

/// What the coach thinks of an answer.
class TurnReview {
  const TurnReview({
    required this.clearPercent,
    required this.feedback,
    required this.fixes,
    required this.mistakes,
    required this.betterVariant,
    required this.betterReason,
    required this.repeatTarget,
  });

  /// [typed] answers have no pronunciation, whatever number comes with them.
  factory TurnReview.fromJson(
    Map<String, Object?> json, {
    required String learnerText,
    required bool typed,
  }) {
    final clear = typed ? null : json.number('intelligibility_pct')?.round().clamp(0, 100);
    final better = json.text('better_native_variant');
    return TurnReview(
      clearPercent: clear,
      feedback: json.text('spoken_feedback_localized'),
      fixes: [
        if (clear != null)
          for (final fix in json.objects('pinpoint_fixes'))
            if (fix.text('word').isNotEmpty)
              PinpointFix(
                word: fix.text('word'),
                wrongPart: fix.text('wrong_part'),
                howToFix: fix.text('how_to_fix_uz'),
              ),
      ],
      mistakes: [for (final mistake in json.objects('mistakes')) Correction.fromJson(mistake)],
      betterVariant: _sameWords(better, learnerText) ? '' : better,
      betterReason: json.text('upgrade_reason_uz'),
      repeatTarget: json['turn_status'] == 'needs_repair' ? json.text('retry_target') : '',
    );
  }

  /// How clear the voice was, or `null` when it was not rated: the answer was typed, or the AI got
  /// only its words. Then there are no [fixes] either.
  final int? clearPercent;
  final String feedback;
  final List<PinpointFix> fixes;
  final List<Correction> mistakes;

  /// A more natural way to say it, or empty when there is nothing to improve.
  final String betterVariant;
  final String betterReason;

  /// The phrase to say once more, or empty.
  final String repeatTarget;

  /// Whether two phrases differ in case and punctuation only.
  static bool _sameWords(String a, String b) {
    String words(String s) =>
        s.toLowerCase().replaceAll(RegExp(r'[^\p{L}\p{N}]+', unicode: true), ' ').trim();
    return words(a) == words(b);
  }
}

/// One exchange: what the learner said, what the partner answered, what the coach thinks of it.
class CoachTurn {
  const CoachTurn({
    required this.id,
    required this.learnerText,
    required this.typed,
    required this.partnerReply,
    this.ideas = const [],
    this.review,
    this.isReviewing = false,
  });

  /// A turn of a conversation that was saved, perhaps by the web app.
  factory CoachTurn.saved(Map<String, Object?> json) {
    final typed = json.flag('typed');
    final learnerText = json.text('heardText').isEmpty
        ? json.text('intendedEnglish')
        : json.text('heardText');
    return CoachTurn(
      id: json.text('id'),
      learnerText: learnerText,
      typed: typed,
      partnerReply: json.text('aiReply'),
      // Said in a live talk, where single sentences are not looked at
      review: json.flag('live')
          ? null
          : TurnReview.fromJson(
              {
                'intelligibility_pct': json['intelligibilityPct'],
                'spoken_feedback_localized': json['spokenFeedbackLocalized'],
                'pinpoint_fixes': json['pinpointFixes'],
                'mistakes': json['mistakes'],
                'better_native_variant': json['betterVariant'],
                'upgrade_reason_uz': json['upgradeReasonUz'],
              },
              learnerText: learnerText,
              typed: typed,
            ),
    );
  }

  final String id;
  final String learnerText;
  final bool typed;
  final String partnerReply;

  /// Ways to answer the partner.
  final List<String> ideas;

  /// `null` while it is on its way, and for good when it could not be made.
  final TurnReview? review;

  /// The partner has answered; the corrections are still on their way.
  final bool isReviewing;

  CoachTurn reviewed(TurnReview? review) => CoachTurn(
    id: id,
    learnerText: learnerText,
    typed: typed,
    partnerReply: partnerReply,
    ideas: ideas,
    review: review,
  );
}

/// What happens during a turn, in this order.
sealed class TalkEvent {
  const TalkEvent();
}

class LearnerHeard extends TalkEvent {
  const LearnerHeard(this.text);
  final String text;
}

class PartnerReplied extends TalkEvent {
  const PartnerReplied({
    required this.turnId,
    required this.text,
    required this.ideas,
    required this.threadId,
  });

  final String turnId;
  final String text;
  final List<String> ideas;
  final String threadId;
}

class TurnReviewed extends TalkEvent {
  const TurnReviewed({required this.turnId, required this.analysis});

  final String turnId;

  /// `null` when it could not be made; the talk goes on without it.
  final Map<String, Object?>? analysis;
}

/// What came out of a whole conversation.
class TalkSummary {
  const TalkSummary({
    required this.text,
    required this.mistakes,
    required this.phrases,
    required this.nextStep,
  });

  factory TalkSummary.fromJson(Map<String, Object?> json) => TalkSummary(
    text: json.text('summary'),
    mistakes: [for (final mistake in json.objects('mistakes')) Correction.fromJson(mistake)],
    phrases: [
      for (final phrase in json.objects('phrases'))
        (english: phrase.text('english'), meaning: phrase.text('meaning')),
    ],
    nextStep: json.text('nextStep'),
  );

  final String text;
  final List<Correction> mistakes;
  final List<({String english, String meaning})> phrases;
  final String nextStep;
}
