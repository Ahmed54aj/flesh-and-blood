import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyReactionEffect, calculateCombatDamage, createCombatChain, createCombatLink,
  grantGoAgain, passCombatPriority,
} from '../ui/script/combat.js';
import { chooseNpcReaction } from '../ui/script/game.js';

test('Go Again grants one Action Point and leaves the chain available for another link', () => {
  const chain = createCombatChain('you');
  const opener = createCombatLink({ name: 'Opener', power: 4, goAgain: true });
  chain.links.push(opener);
  chain.currentLink = null;
  const actionPoints = grantGoAgain(opener, 0);

  assert.equal(actionPoints, 1);
  const followUp = createCombatLink({ name: 'Follow-up', power: 5 });
  chain.links.push(followUp);
  chain.currentLink = followUp;
  assert.equal(chain.links.length, 2);
});

test('reaction priority resolves stack items last-in, first-out after both pass', () => {
  const chain = createCombatChain('you');
  chain.priority = 'you';
  chain.reactions.push(
    { card: { name: 'Bottom reaction' } },
    { card: { name: 'Top reaction' } },
  );

  assert.equal(passCombatPriority(chain, 'you'), 'priority');
  assert.equal(chain.priority, 'npc');
  assert.equal(passCombatPriority(chain, 'npc'), 'resolve-stack');
  assert.equal(chain.priority, 'you');
  assert.equal(chain.reactions.pop().card.name, 'Top reaction');
  assert.equal(passCombatPriority(chain, 'you'), 'priority');
  assert.equal(passCombatPriority(chain, 'npc'), 'resolve-stack');
  assert.equal(chain.reactions.pop().card.name, 'Bottom reaction');
  assert.equal(passCombatPriority(chain, 'you'), 'priority');
  assert.equal(passCombatPriority(chain, 'npc'), 'damage');
});

test('resolved attack and defense reactions modify damage before the Damage Step', () => {
  const link = createCombatLink({ name: 'Attack', power: 5 });
  applyReactionEffect(link, { attackPower: 4 });
  applyReactionEffect(link, {
    defense: 3,
    player: 'npc',
    card: { name: 'Defense Reaction', defense: 3 },
  });

  assert.deepEqual(calculateCombatDamage(link), {
    attackPower: 9,
    defense: 3,
    damage: 6,
  });
});

test('over-defending prevents damage and therefore produces no hit', () => {
  const link = createCombatLink({ name: 'Attack', power: 5 });
  link.defenders.push({ card: { defense: 5 } });
  applyReactionEffect(link, { defense: 2, player: 'npc', card: { defense: 2 } });

  assert.equal(calculateCombatDamage(link).damage, 0);
});

test('NPC saves Pummel for a qualifying attack and finds pitch to pay its cost', () => {
  const pummel = { name: 'Pummel', attackReaction: true, cost: 2 };
  const fuel = { name: 'Blue Fuel', pitch: 3 };
  const player = { hand: [pummel, fuel] };

  assert.equal(chooseNpcReaction(player, 'attack', 1, 4, 0, 20), null);
  const choice = chooseNpcReaction(player, 'attack', 2, 4, 0, 20);
  assert.equal(choice.card, pummel);
  assert.deepEqual(choice.pitchPlan, [fuel]);
});
