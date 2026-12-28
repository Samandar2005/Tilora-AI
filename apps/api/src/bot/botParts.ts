/** What every part of the bot writes its messages with. */
export type Button =
  { text: string; callback_data: string } | { text: string; web_app: { url: string } };

export const keyboard = (...rows: Array<Button[] | false>) => ({
  inline_keyboard: rows.filter((row): row is Button[] => row !== false && row.length > 0),
});

export const escapeHtml = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
