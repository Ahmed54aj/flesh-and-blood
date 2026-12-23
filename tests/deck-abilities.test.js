import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  evaluateWeaponAttack, isLegalWeaponLoadout,
} from '../ui/script/character-weapon-rules.js';
import { npcPickWeapons } from '../ui/script/game.js';

const deckRoot = new URL('../ui/data/decks/', import.meta.url);
const deckDirectories = fs.readdirSync(deckRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory());
const deckFiles = deckDirectories.flatMap((directory) =>
  fs.readdirSync(new URL(`${directory.name}/`, deckRoot))
    .filter((filename) => filename.endsWith('.json'))
    .map((filename) => new URL(`${directory.name}/${filename}`, deckRoot)));

test('every saved deck has a hero ability record and complete weapon ability records', () => {
  assert.equal(deckFiles.length, 15);
  for (const fileUrl of deckFiles) {
    const deck = JSON.parse(fs.readFileSync(fileURLToPath(fileUrl), 'utf8'));
    const heroes = deck.cards.filter((card) => /\bHero\s*-\s*Young\b/i.test(card.printed_typebox || ''));
    const weapons = deck.cards.filter((card) => /\bWeapon\b/i.test(card.printed_typebox || ''));
    const offHands = deck.cards.filter((card) => /\bOff-Hand\b/i.test(card.printed_typebox || ''));

    assert.equal(heroes.length, 1, `${deck.cards[0].printed_name}: one hero`);
    assert.ok(heroes[0].ability?.summary, `${heroes[0].printed_name}: ability details saved`);
    for (const weapon of weapons) {
      assert.ok(weapon.ability?.summary, `${weapon.printed_name}: ability details saved`);
      assert.ok(weapon.ability.activation, `${weapon.printed_name}: activation data saved`);
    }

    const weaponLoadout = [...weapons, ...offHands].map((weapon) => ({
      cardId: weapon.card_id,
      grip: weapon.printed_typebox.match(/\b(1H|2H)\b/i)?.[1]?.toUpperCase() || '2H',
      offHand: /\bOff-Hand\b/i.test(weapon.printed_typebox || ''),
    }));
    const zones = heroes[0].ability.ability === 'weapon-zone-and-high-cost-bonus' ? 1 : 2;
    const npcLoadout = npcPickWeapons(weaponLoadout, zones);
    assert.ok(isLegalWeaponLoadout(npcLoadout, zones), `${heroes[0].printed_name}: legal NPC weapon loadout`);
  }
});

test('weapon attacks use saved activation, cost, power, conditions, and once-per-turn state', () => {
  const attack = (name, context) => {
    const file = deckFiles.find((candidate) =>
      JSON.parse(fs.readFileSync(fileURLToPath(candidate), 'utf8')).cards
        .some((card) => card.printed_name === name && card.ability?.activation === 'attack'));
    const card = JSON.parse(fs.readFileSync(fileURLToPath(file), 'utf8')).cards
      .find((entry) => entry.printed_name === name);
    const weapon = {
      cardId: card.card_id,
      name: card.printed_name,
      ability: card.ability,
    };
    return evaluateWeaponAttack({ ...weapon, rules: weapon.ability }, context);
  };

  assert.deepEqual(
    (({ cost, power, goAgain }) => ({ cost, power, goAgain }))(attack('Sledge of Anvilheim', {})),
    { cost: 3, power: 6, goAgain: false },
  );
  assert.equal(attack("Titan's Fist", { pitchedCosts: [3] }).power, 4);
  assert.equal(attack('Searing Emberblade', { draconicLinks: 2 }).goAgain, true);
  assert.equal(attack('Mandible Claw', { discardedCost: 6 }).goAgain, true);
  assert.equal(attack('Dawnblade', { usedThisTurn: true }), null);
});

test('off-hand equipment shares weapon zones and Kayo is limited to one zone', () => {
  const oneHanded = { grip: '1H', offHand: false };
  const offHand = { grip: '1H', offHand: true };
  const twoHanded = { grip: '2H', offHand: false };
  assert.equal(isLegalWeaponLoadout([oneHanded, offHand]), true);
  assert.equal(isLegalWeaponLoadout([offHand, { ...offHand }]), false);
  assert.equal(isLegalWeaponLoadout([twoHanded, offHand]), false);
  assert.equal(isLegalWeaponLoadout([oneHanded], 1), true);
  assert.equal(isLegalWeaponLoadout([oneHanded, offHand], 1), false);
});
