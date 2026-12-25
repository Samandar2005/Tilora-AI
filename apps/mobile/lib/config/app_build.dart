/// Which build this is. The release script says it (`npm run app:release`); a build made by hand has no
/// number and never looks for a newer one.
abstract final class AppBuild {
  static const int number = int.fromEnvironment('APP_BUILD');
}
