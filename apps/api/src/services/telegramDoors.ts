import { randomBytes, randomInt } from 'node:crypto';

/** How long somebody has to find the message in Telegram and answer it. */
export const DOOR_SEC = 5 * 60;
const MAX_DOORS = 5_000;

/**
 * Something that is begun on the site or in the app and agreed to in Telegram: signing in, or giving an
 * account its Telegram.
 */
export interface Door {
  kind: 'login' | 'link';
  /** Stands on the screen where it was begun. Whoever picks it in Telegram sees that screen. */
  number: number;
  choices: number[];
  /** `link`: the account that asks for a Telegram. */
  userId: string;
  /** The account that was opened, once its owner has agreed. */
  openedBy: string | null;
}

/**
 * The code of a door is a part of the link to Telegram and may be seen by others. What is behind the door
 * is given only to the holder of its secret, which never leaves the place where it was begun.
 * Kept in memory: a restart of the server only means that somebody has to press the button again.
 */
export class TelegramDoors {
  private readonly doors = new Map<string, Door & { secret: string; until: number }>();

  constructor(private readonly now: () => number = Date.now) {}

  public open(kind: Door['kind'], userId = ''): { code: string; secret: string; number: number } {
    this.sweep();
    const numbers = new Set<number>();
    while (numbers.size < 3) numbers.add(randomInt(10, 100));
    const choices = [...numbers];
    const number = choices[randomInt(choices.length)];
    const code = randomBytes(12).toString('base64url');
    const secret = randomBytes(32).toString('base64url');
    this.doors.set(code, {
      kind,
      number,
      choices,
      userId,
      openedBy: null,
      secret,
      until: this.now() + DOOR_SEC * 1000,
    });
    return { code, secret, number };
  }

  /** The door a link leads to, while nobody has answered. */
  public at(code: string): Door | null {
    const door = this.doors.get(code);
    return door && door.until > this.now() && door.openedBy === null ? door : null;
  }

  public openFor(code: string, userId: string): void {
    const door = this.doors.get(code);
    if (door) door.openedBy = userId;
  }

  public close(code: string): void {
    this.doors.delete(code);
  }

  /**
   * What the holder of the secret finds: `null` when the door is gone, otherwise whether it is open.
   * An open door is passed once.
   */
  public pass(secret: string): { openedBy: string | null } | null {
    for (const [code, door] of this.doors) {
      if (door.secret !== secret) continue;
      if (door.until <= this.now()) break;
      if (door.openedBy !== null) this.doors.delete(code);
      return { openedBy: door.openedBy };
    }
    return null;
  }

  private sweep(): void {
    for (const [code, door] of this.doors) {
      if (door.until <= this.now() || this.doors.size >= MAX_DOORS) this.doors.delete(code);
    }
  }
}
