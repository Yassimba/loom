import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Link, type Roam } from '../src/link.ts';

type Client = Awaited<ReturnType<Roam['connect']>>;

/** A Roam that lets everyone in, and what became of each connection. */
function place(name: string) {
  const made: { closed: boolean; lose(): void }[] = [];
  const roam: Roam & { down?: boolean } = {
    elsewhere: name,
    discover: async () => name,
    async connect(_, lost) {
      if (roam.down) throw Error(`${name} is down`);
      const one = { closed: false, lose: lost };
      made.push(one);
      return { name, close: () => (one.closed = true) } as unknown as Client;
    },
  };
  return { roam, made };
}
const arrive = async () => ({ cancelled: false });
const nameOf = (link: Link) => (link.client as unknown as { name: string }).name;

async function linkTo(from: ReturnType<typeof place>) {
  const link = new Link(from.roam.elsewhere!, from.roam);
  await link.open();
  return link;
}

test('goes over to another Roam and lets go of the first', async () => {
  const [a, b] = [place('a'), place('b')];
  const link = await linkTo(a);
  const during = async () => {
    assert.equal(nameOf(link), 'b');
    assert.equal(a.made[0].closed, false, 'the first one stays until the other is shown');
    return arrive();
  };
  assert.equal(await link.move(b.roam, during), true);
  assert.deepEqual([link.elsewhere, link.origin, a.made[0].closed], ['b', 'b', true]);
  a.made[0].lose();
  assert.equal(link.online, true, 'the end of the first one says nothing about the second');
  link.close();
});

test('stays where it is when the other cannot be reached, shown or is refused', async () => {
  const [a, b] = [place('a'), place('b')];
  const link = await linkTo(a);
  b.roam.down = true;
  await assert.rejects(link.move(b.roam, arrive), /b is down/);
  b.roam.down = false;
  await assert.rejects(
    link.move(b.roam, async () => Promise.reject(Error('no folder'))),
    /no folder/,
  );
  assert.equal(await link.move(b.roam, async () => ({ cancelled: true })), false);
  assert.deepEqual([nameOf(link), link.elsewhere, link.origin], ['a', 'a', 'a']);
  assert.equal(a.made[0].closed, false);
  assert.ok(b.made.every(({ closed }) => closed));
  link.close();
});

test('leaves a Roam that is out of reach, and no longer looks for it', async () => {
  const [a, b] = [place('a'), place('b')];
  const link = await linkTo(a);
  a.roam.down = true;
  a.made[0].lose();
  assert.equal(link.online, false);
  assert.equal(await link.move(b.roam, arrive), true);
  a.roam.down = false;
  await delay(700);
  assert.deepEqual([nameOf(link), a.made.length], ['b', 1]);
  link.close();
});

test('looks on for a Roam that is out of reach when it could not leave it', async () => {
  const [a, b] = [place('a'), place('b')];
  const link = await linkTo(a);
  a.roam.down = true;
  a.made[0].lose();
  assert.equal(await link.move(b.roam, async () => ({ cancelled: true })), false);
  a.roam.down = false;
  await delay(1200);
  assert.deepEqual([nameOf(link), a.made.length], ['a', 2], 'once, not twice');
  link.close();
});
