import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';

import '../../../../data/app_settings.dart';
import '../../../../data/local_store.dart';
import '../../../../data/repositories/offline_cache_repository.dart';
import '../../../../data/services/tilora_api_service.dart';
import '../../../../domain/json_reader.dart';
import '../../../../domain/models/review_card.dart';
import '../../../../domain/use_cases/review_schedule.dart';
import '../../../../l10n/app_strings.dart';
import '../../../core/error_text.dart';

/// The learner's words and mistakes, the same as in the web app and the Telegram bot.
///
/// They are kept on the phone, so they can be reviewed without internet. Reviews wait there until
/// the server has taken them. Without an account there are a few words to start with.
class WordsViewModel extends ChangeNotifier {
  WordsViewModel({
    required this._api,
    required this._store,
    required this._settings,
    required this._practice,
    this._now = DateTime.now,
  });

  static const String cacheKey = 'tilora.words.v2';

  final TiloraApiService _api;
  final LocalStore _store;
  final AppSettings _settings;
  final OfflineCacheRepository _practice;
  final DateTime Function() _now;

  /// Whose words these are; `null` for the words to start with.
  String? _owner;
  List<LearnerWord> _words = const [];
  List<Mistake> _mistakes = const [];
  List<SentReview> _waiting = const [];
  String? _loadingFor;
  Tr? _problem;
  Future<void>? _sending;
  bool _disposed = false;

  bool get isAccount => _owner != null;
  bool get isLoading => _owner != null && _loadingFor == _owner;
  Tr? get problem => _problem;

  /// Reviews the server does not know about yet.
  int get waiting => _waiting.length;

  List<LearnerWord> get words => _owner == null ? _practice.starterWords(_settings.uiLang) : _words;
  List<Mistake> get mistakes => _mistakes;

  List<LearnerWord> get dueWords => _due(words);
  List<Mistake> get dueMistakes => _due(_mistakes);

  List<T> _due<T extends ReviewCard>(List<T> cards) => [
    for (final card in cards)
      if (ReviewSchedule.isDue(card.memory, _now())) card,
  ];

  /// Shows the words of an account: first those kept on the phone, then the server's.
  Future<void> open(String owner) async {
    if (_owner != owner) {
      _owner = owner;
      _readCache(owner);
      notifyListeners();
    }
    await refresh();
  }

  /// Shows the words kept on the phone while the server cannot say who is signed in.
  void openKept() {
    if (_owner != null) return;
    final owner = _kept().text('owner');
    if (owner.isEmpty) return;
    _owner = owner;
    _readCache(owner);
    notifyListeners();
  }

  /// Puts the learner's words away. They leave the phone, unless the learner did not choose to sign
  /// out and will be back: then what was reviewed without internet still has to be sent.
  Future<void> close({required bool keep}) async {
    _owner = null;
    _words = const [];
    _mistakes = const [];
    _waiting = const [];
    _problem = null;
    notifyListeners();
    if (!keep) await _store.write(cacheKey, '');
  }

  Future<void> refresh() async {
    final owner = _owner;
    if (owner == null || _loadingFor == owner) return;
    _loadingFor = owner;
    _problem = null;
    notifyListeners();
    try {
      await _sendWaiting();
      final found = await Future.wait<List<ReviewCard>>([_api.fetchWords(), _api.fetchMistakes()]);
      if (_owner != owner) return;
      _words = found[0].cast<LearnerWord>().toList();
      _mistakes = found[1].cast<Mistake>().toList();
      // Something was reviewed while the answer was on its way: the phone knows better
      for (final review in _waiting) {
        _remember(review);
      }
      _writeCache();
    } on ApiException catch (e) {
      if (_owner == owner) _problem = e.error.text;
    } finally {
      if (_loadingFor == owner) _loadingFor = null;
      _changed();
    }
  }

  /// Notes how easy a card was. It counts at once; the server is told as soon as it can be.
  void grade(ReviewCard card, ReviewGrade grade) {
    final now = _now().toUtc();
    if (_owner == null) {
      unawaited(_practice.gradeWord(card.id, grade, now: now));
      notifyListeners();
      return;
    }
    final review = SentReview(isMistake: card is Mistake, id: card.id, grade: grade, at: now);
    _remember(review);
    _waiting = [..._waiting, review];
    _writeCache();
    notifyListeners();
    unawaited(send());
  }

  /// Sends the reviews that are waiting, as far as the connection allows.
  Future<void> send() => _sendWaiting().catchError((Object _) {});

  /// Adds a word the learner has met somewhere. Throws an [ApiException]. Returns the word, and
  /// whether it is new.
  Future<({LearnerWord word, bool isNew})> add(String text, {String meaning = ''}) async {
    final owner = _owner;
    final added = await _api.addWord(text, meaning: meaning);
    if (_owner == owner && _words.every((word) => word.id != added.word.id)) {
      _words = [added.word, ..._words];
      _writeCache();
      notifyListeners();
    }
    return added;
  }

  /// Something that was no mistake after all.
  Future<void> removeMistake(Mistake mistake) async {
    final before = _mistakes;
    _mistakes = [
      for (final item in _mistakes)
        if (item.id != mistake.id) item,
    ];
    notifyListeners();
    try {
      await _api.deleteMistake(mistake.id);
      _writeCache();
    } on ApiException catch (e) {
      _mistakes = before;
      _problem = e.error.text;
      notifyListeners();
    }
  }

  void _remember(SentReview review) {
    List<T> graded<T extends ReviewCard>(List<T> cards) => [
      for (final card in cards)
        if (card.id != review.id || _isKnown(card, review))
          card
        else
          card.remembered(ReviewSchedule.review(card.memory, review.grade, review.at)) as T,
    ];
    if (review.isMistake) {
      _mistakes = graded(_mistakes);
    } else {
      _words = graded(_words);
    }
  }

  static bool _isKnown(ReviewCard card, SentReview review) =>
      card.memory.lastUsedAt?.isBefore(review.at) == false;

  /// Sends the waiting reviews one after another; two calls at once share the work.
  Future<void> _sendWaiting() => _sending ??= _sendAll().whenComplete(() => _sending = null);

  Future<void> _sendAll() async {
    final owner = _owner;
    while (_owner == owner && _waiting.isNotEmpty) {
      final next = _waiting.first;
      try {
        await _api.sendReview(next);
      } on ApiException catch (e) {
        // A card that is gone, or a review the server will never take, must not hold up the others
        final isHopeless = e.error == ApiError.gone || e.error == ApiError.invalidInput;
        if (!isHopeless) rethrow;
      }
      if (_owner != owner) return;
      _waiting = _waiting.skip(1).toList();
      _writeCache();
      _changed();
    }
  }

  void _changed() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }

  void _readCache(String owner) {
    _words = const [];
    _mistakes = const [];
    _waiting = const [];
    final json = _kept();
    if (json.text('owner') != owner) return;
    _words = [for (final word in json.objects('words')) LearnerWord.fromJson(word)];
    _mistakes = [for (final mistake in json.objects('mistakes')) Mistake.fromJson(mistake)];
    _waiting = [for (final review in json.objects('waiting')) ?SentReview.fromJson(review)];
  }

  Map<String, Object?> _kept() {
    try {
      return asObject(jsonDecode(_store.read(cacheKey) ?? '{}'));
    } on FormatException {
      return const {}; // damaged: the server has everything but the reviews that were waiting
    }
  }

  void _writeCache() {
    final owner = _owner;
    if (owner == null) return;
    unawaited(
      _store.write(
        cacheKey,
        jsonEncode({
          'owner': owner,
          'words': [for (final word in _words) word.toJson()],
          'mistakes': [for (final mistake in _mistakes) mistake.toJson()],
          'waiting': [for (final review in _waiting) review.toJson()],
        }),
      ),
    );
  }
}
