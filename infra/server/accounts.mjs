// Runs inside the container of the API, with its own code, database and secrets: see accounts.sh
import { randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const [action = 'list', login, more] = process.argv.slice(2);
const load = (file) => import(`file:///app/apps/api/dist/${file}`);
const [{ signPasswordResetToken }, { signTiloraToken }, { env }, { PrismaTiloraStore }] =
  await Promise.all(
    ['auth/passwordReset.js', 'auth/telegramAuth.js', 'config/env.js', 'store/tiloraStore.js'].map(
      load,
    ),
  );

const FOR_EVER = new Date('9999-12-31T23:59:59.000Z');
const LINK_SEC = 30 * 86_400;
const LINK_SEC_ITSELF = 30 * 60; // what signPasswordResetToken adds
const prisma = new PrismaClient();
const store = new PrismaTiloraStore(prisma);
const now = () => Math.floor(Date.now() / 1000);
const until = (date) =>
  date.getUTCFullYear() === 9999 ? 'umrbod' : `${date.toISOString().slice(0, 10)} gacha`;

async function accountOf(name) {
  if (!name) throw new Error('Login yozing, masalan: look ali');
  const row = await prisma.user.findFirst({
    where: { OR: [{ username: name.toLowerCase().replace(/^@/, '') }, { id: name }] },
    select: { id: true },
  });
  if (!row) throw new Error(`Bunday akkaunt yo'q: ${name}`);
  return store.getUserById(row.id);
}

async function givePro(userId, days) {
  const count = Number(days);
  if (days !== undefined && !(count > 0)) throw new Error(`Kunlar soni noto'g'ri: ${days}`);
  const expiresAt = days === undefined ? FOR_EVER : new Date(Date.now() + count * 86_400_000);
  await prisma.subscription.create({
    data: { userId, provider: 'B2B_INVOICE', planCode: 'LIFETIME', amountUzs: 0, expiresAt },
  });
  return until(expiresAt);
}

/** Whoever opens it chooses the password. An older link stops working once a password is chosen. */
async function linkFor(user) {
  const { passwordHash, sessionVersion } = await store.getAuthState(user.id);
  const token = signPasswordResetToken(
    { userId: user.id, passwordHash, sessionVersion },
    env.JWT_SECRET,
    now() + LINK_SEC - LINK_SEC_ITSELF,
  );
  return `Parol qo'yish havolasi (bir marta, 30 kun ishlaydi):\n${env.TMA_WEB_URL}/#reset=${token}`;
}

const actions = {
  async list() {
    const users = await prisma.user.findMany({
      orderBy: { createdAt: 'asc' },
      select: {
        id: true, username: true, displayName: true, lastActiveDate: true,
        subscriptions: { where: { status: 'ACTIVE', expiresAt: { gt: new Date() } }, orderBy: { expiresAt: 'desc' }, take: 1 },
      },
    }); // prettier-ignore
    for (const user of users) {
      const [plan] = user.subscriptions;
      console.log(
        [
          (user.username ?? user.id).padEnd(26),
          user.displayName.slice(0, 24).padEnd(25),
          (plan ? `PRO ${until(plan.expiresAt)}` : 'bepul').padEnd(21),
          user.lastActiveDate ? `oxirgi mashq ${user.lastActiveDate}` : 'hali mashq qilmagan',
        ].join(' '),
      );
    }
    console.log(`Jami: ${users.length}`);
  },

  async look() {
    const user = await accountOf(login);
    const access = signTiloraToken(
      { sub: user.id, isPro: user.isPro, uiLang: user.uiLang, sv: user.sessionVersion },
      env.JWT_SECRET,
      60,
    );
    const res = await fetch('http://127.0.0.1:3000/api/v1/account/me', {
      headers: { authorization: `Bearer ${access}` },
    });
    const { user: seen, quota } = await res.json();
    console.log(
      `${login}: "${seen.displayName}", ${seen.isPro ? 'PRO' : 'bepul'}, daraja ${seen.cefrLevel}`,
    );
    console.log(
      `Bugun qolgani: gapirish ${quota.voiceSecRemaining} s, imtihon ${quota.examsRemaining}, qo'ng'iroq ${quota.liveSecRemaining >= 999_999 ? 'cheklovsiz' : `${quota.liveSecRemaining} s`}`,
    );
  },

  async make() {
    if (!login) throw new Error('Login yozing, masalan: make ali "Ali Valiyev"');
    const user = await store.createLocalAccount({
      username: login,
      displayName: more ?? login,
      password: randomBytes(24).toString('base64url'), // nobody sees it: the link chooses another
    });
    console.log(`Ochildi: ${user.username}, PRO ${await givePro(user.id)}`);
    console.log(await linkFor(user));
  },

  async pro() {
    const user = await accountOf(login);
    console.log(`${login}: PRO ${await givePro(user.id, more)}`);
  },

  async free() {
    const user = await accountOf(login);
    const { count } = await prisma.subscription.updateMany({
      where: { userId: user.id, status: 'ACTIVE' },
      data: { status: 'CANCELLED' },
    });
    console.log(`${login}: endi bepul (${count} ta obuna to'xtatildi)`);
  },

  async link() {
    console.log(await linkFor(await accountOf(login)));
  },
};

try {
  if (!Object.hasOwn(actions, action)) {
    throw new Error(`Bunday amal yo'q: ${action}. Bor: ${Object.keys(actions).join(', ')}`);
  }
  await actions[action]();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
