import '../models/phonetic_rule.dart';

/// Days are counted in Tashkent, wherever the phone is: the server does the same.
const Duration _tashkent = Duration(hours: 5);

/// "2026-12-25".
String tashkentDay(DateTime time) => _key(time.toUtc().add(_tashkent));

String addDays(String day, int days) {
  final date = DateTime.tryParse('${day}T00:00:00Z');
  return date == null ? day : _key(date.add(Duration(days: days)));
}

String _key(DateTime date) => date.toIso8601String().substring(0, 10);

const Map<UiLang, String> _months = {
  UiLang.uzLatn: 'yanvar fevral mart aprel may iyun iyul avgust sentabr oktabr noyabr dekabr',
  UiLang.uzCyrl: 'январь февраль март апрель май июнь июль август сентябрь октябрь ноябрь декабрь',
  UiLang.ru: 'января февраля марта апреля мая июня июля августа сентября октября ноября декабря',
  UiLang.en:
      'January February March April May June July August September October November December',
};

/// "28-dekabr", "28 декабря" or "28 December" for "2026-12-28".
String dayName(String day, UiLang lang) {
  final date = DateTime.tryParse('${day}T00:00:00Z');
  if (date == null) return day;
  final month = _months[lang]!.split(' ')[date.month - 1];
  return lang == UiLang.uzLatn ? '${date.day}-$month' : '${date.day} $month';
}
