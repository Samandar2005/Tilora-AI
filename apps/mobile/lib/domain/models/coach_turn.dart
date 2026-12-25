import 'dart:typed_data';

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
}

class PinpointFix {
  const PinpointFix({required this.word, required this.wrongPart, required this.howToFix});

  final String word;
  final String wrongPart;
  final String howToFix;
}

/// A voice made by the server.
class VoiceClip {
  const VoiceClip({required this.bytes, required this.mimeType});

  final Uint8List bytes;
  final String mimeType;
}

/// One exchange: what the learner said, what the coach thinks of it, what the partner answered.
class CoachTurn {
  const CoachTurn({
    required this.learnerText,
    required this.typed,
    required this.clearPercent,
    required this.feedback,
    required this.fixes,
    required this.betterVariant,
    required this.betterReason,
    required this.partnerReply,
    required this.repeatTarget,
    this.feedbackVoice,
    this.englishVoice,
  });

  final String learnerText;

  final bool typed;

  /// How clear the voice was, or `null` when it was not rated: the answer was typed, or the AI got
  /// only its words. Then there are no [fixes] either.
  final int? clearPercent;
  final String feedback;
  final List<PinpointFix> fixes;

  /// A more natural way to say it, or empty when there is nothing to improve.
  final String betterVariant;
  final String betterReason;

  /// Empty when the learner is asked to repeat first.
  final String partnerReply;

  /// The phrase to say once more before the conversation goes on, or empty.
  final String repeatTarget;

  /// The coach's explanation in the learner's language.
  final VoiceClip? feedbackVoice;

  /// The partner's reply, or how to say [repeatTarget].
  final VoiceClip? englishVoice;

  CoachTurn withoutVoices() => CoachTurn(
        learnerText: learnerText,
        typed: typed,
        clearPercent: clearPercent,
        feedback: feedback,
        fixes: fixes,
        betterVariant: betterVariant,
        betterReason: betterReason,
        partnerReply: partnerReply,
        repeatTarget: repeatTarget,
      );
}
