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
    ApiError.clipIncomplete => Tr.errorConnection,
    ApiError.noSpeech => Tr.errorNoSpeech,
    ApiError.tooShort => Tr.errorTooShort,
    ApiError.writeInstead => Tr.errorWriteInstead,
    ApiError.notUnderstood => Tr.errorNotUnderstood,
    ApiError.needsPro => Tr.onlyPro,
    ApiError.gone => Tr.errorGone,
    ApiError.wrongCode => Tr.errorWrongCode,
    ApiError.ownGroup => Tr.errorOwnGroup,
    ApiError.groupFull => Tr.errorGroupFull,
    ApiError.noAttemptsLeft => Tr.errorNoAttempts,
    ApiError.homeworkClosed => Tr.errorHomeworkClosed,
    ApiError.telegramOff => Tr.errorTelegramOff,
    ApiError.telegramTaken => Tr.errorTelegramTaken,
    ApiError.doorGone => Tr.errorDoorGone,
  };
}
