import 'dart:typed_data';

import '../json_reader.dart';

/// What the conversation is about. [code] is what the API understands.
enum CoachTopic {
  daily('daily_life'),
  introduction('introduction'),
  work('work_it'),
  travel('travel_visa'),
  dispatch('dispatch'),
  exam('ielts_dtm');

  const CoachTopic(this.code);
  final String code;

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
  const Correction({required this.said, required this.correct, required this.why, this.hint = ''});

  factory Correction.fromJson(Map<String, Object?> json) => Correction(
    said: json.text('said'),
    correct: json.text('correct'),
    why: json.text('why'),
    hint: json.text('hint'),
  );

  final String said;
  final String correct;
  final String why;

  /// Makes the learner think without telling the answer; empty outside of talks.
  final String hint;
}

/// How a mistake was settled: put right by the learner, or shown to them.
enum MistakeEnd {
  self,
  shown;

  static MistakeEnd? fromCode(Object? code) => values.where((it) => it.name == code).firstOrNull;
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

/// A line of the partner once more in easier words, for somebody who did not understand it.
class SimplerLine {
  const SimplerLine({required this.text, required this.meaning, required this.words});

  factory SimplerLine.fromJson(Map<String, Object?> json) => SimplerLine(
    text: json.text('text'),
    meaning: json.text('meaning'),
    words: [
      for (final word in json.objects('words'))
        (english: word.text('english'), meaning: word.text('meaning')),
    ],
  );

  final String text;

  /// What the first line means, in the learner's language.
  final String meaning;

  /// What was hard in it.
  final List<({String english, String meaning})> words;
}

/// How to say something the learner asked about in their own language.
class HowToSay {
  const HowToSay({required this.heard, required this.phrases, required this.note});

  factory HowToSay.fromJson(Map<String, Object?> json) => HowToSay(
    heard: json.text('heard'),
    phrases: [for (final phrase in json.objects('phrases')) phrase.text('english')],
    note: json.text('note'),
  );

  /// What was understood of the question.
  final String heard;
  final List<String> phrases;

  /// What English does differently, or empty.
  final String note;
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
    this.simpler,
    this.mistakeEnd,
    this.nextHint = '',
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
      ideas: [for (final idea in json.objects('nextReplyIdeas')) idea.text('english')],
      simpler: json['simpler'] == null ? null : SimplerLine.fromJson(json.object('simpler')),
      mistakeEnd: MistakeEnd.fromCode(json.object('fix')['by']),
      // Of a live talk only the longest sentences are listened to again
      review: json.flag('live') && json['intelligibilityPct'] == null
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

  /// The partner's line in easier words, once the learner has asked for it.
  final SimplerLine? simpler;

  /// How the mistake ended, or `null` while nobody has settled it.
  final MistakeEnd? mistakeEnd;

  /// A closer hint after a wrong try, or empty.
  final String nextHint;

  /// The mistake as long as the learner may still find it. Until then nothing shows the answer.
  Correction? get openMistake {
    final mistake = review?.mistakes.firstOrNull;
    return mistake != null && mistake.hint.isNotEmpty && mistakeEnd == null ? mistake : null;
  }

  CoachTurn reviewed(TurnReview? review, {String? learnerText}) => CoachTurn(
    id: id,
    learnerText: learnerText ?? this.learnerText,
    typed: typed,
    partnerReply: partnerReply,
    ideas: ideas,
    review: review,
    simpler: simpler,
    mistakeEnd: mistakeEnd,
    nextHint: nextHint,
  );

  CoachTurn corrected(MistakeEnd? end, String hint) => CoachTurn(
    id: id,
    learnerText: learnerText,
    typed: typed,
    partnerReply: partnerReply,
    ideas: ideas,
    review: review,
    simpler: simpler,
    mistakeEnd: end,
    nextHint: hint,
  );

  CoachTurn explained(SimplerLine simpler) => CoachTurn(
    id: id,
    learnerText: learnerText,
    typed: typed,
    partnerReply: partnerReply,
    ideas: ideas,
    review: review,
    isReviewing: isReviewing,
    simpler: simpler,
    mistakeEnd: mistakeEnd,
    nextHint: nextHint,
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
    this.partnerId = '',
  });

  final String turnId;
  final String text;
  final List<String> ideas;
  final String threadId;

  /// Who said it, or empty.
  final String partnerId;
}

class TurnReviewed extends TalkEvent {
  const TurnReviewed({required this.turnId, required this.analysis, this.practisedRule = ''});

  final String turnId;

  /// `null` when it could not be made; the talk goes on without it.
  final Map<String, Object?>? analysis;

  /// A rule that used to go wrong and was right this time, in the learner's language, or empty.
  final String practisedRule;
}

/// A conversation that was saved, on any device.
class SavedTalk {
  const SavedTalk({
    required this.id,
    required this.topic,
    required this.partnerId,
    required this.updatedAt,
    required this.turns,
  });

  factory SavedTalk.fromJson(Map<String, Object?> json) => SavedTalk(
    id: json.text('id'),
    topic: CoachTopic.fromCode(json.text('contextPreset')) ?? CoachTopic.daily,
    partnerId: json.text('partner'),
    updatedAt: json.time('updatedAt'),
    turns: [for (final turn in json.objects('turnsJson')) CoachTurn.saved(turn)],
  );

  final String id;
  final CoachTopic topic;
  final String partnerId;
  final DateTime? updatedAt;
  final List<CoachTurn> turns;

  /// The learner said something in it.
  bool get wasAnswered => turns.any((turn) => turn.learnerText.isNotEmpty);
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
