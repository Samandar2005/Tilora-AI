import { randomUUID } from 'node:crypto';

/** What the learner said in a live talk and what was answered. Either may be empty. */
export interface Exchange {
  /** Becomes the id of the turn when the talk is saved. */
  id: string;
  heard: string;
  said: string;
}

const newExchange = (): Exchange => ({
  id: `turn_${randomUUID().slice(0, 10)}`,
  heard: '',
  said: '',
});

/**
 * Puts the pieces of a live talk into exchanges. The first one may have no learner in it, because
 * the voice speaks first. Words are recognised apart from the answer, so the last ones of a learner
 * may come when they are being answered already.
 */
export class Exchanges {
  readonly list: Exchange[] = [];
  private open = newExchange();
  /** The voice has finished or was interrupted: whatever comes now is new. */
  private isAnswered = false;

  /** The exchange that is going on. */
  get current(): Readonly<Exchange> {
    return this.open;
  }

  heard(text: string): void {
    const isLate = this.list.length > 0 && !this.isAnswered;
    if (this.open.said.trim() && !isLate) this.close();
    this.open.heard += text;
  }

  /** The last words of an answer may come after its end; they still belong to it. */
  said(text: string): void {
    this.open.said += text;
  }

  /** The voice begins to speak. Returns the exchange it answers. */
  beginAnswer(): Readonly<Exchange> {
    if (this.isAnswered && this.open.said.trim()) this.close();
    return this.open;
  }

  endAnswer(): void {
    this.isAnswered = true;
  }

  close(): void {
    const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();
    const { id } = this.open;
    const heard = tidy(this.open.heard);
    const said = tidy(this.open.said);
    if (heard || said) this.list.push({ id, heard, said });
    this.open = newExchange();
    this.isAnswered = false;
  }
}
