import '../../data/services/tilora_api_service.dart';
import '../../l10n/app_strings.dart';

/// What to tell the learner about a failed request.
extension ApiErrorText on ApiError {
  Tr get text => switch (this) {
        ApiError.notConfigured => Tr.noServerBody,
        ApiError.connection => Tr.errorConnection,
        ApiError.server => Tr.errorGeneric,
        ApiError.sessionEnded => Tr.errorSessionEnded,
        ApiError.wrongLogin => Tr.errorWrongLogin,
        ApiError.wrongPassword => Tr.errorWrongPassword,
        ApiError.nameTaken => Tr.errorNameTaken,
        ApiError.invalidInput => Tr.errorInvalidInput,
        ApiError.dailyLimit => Tr.errorDailyLimit,
        ApiError.tooManyAttempts => Tr.errorTooManyAttempts,
        ApiError.noMail => Tr.errorNoMail,
        ApiError.noSpeech => Tr.errorNoSpeech,
      };
}
