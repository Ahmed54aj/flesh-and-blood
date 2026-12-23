export function createCombatChain(attacker) {
  return {
    attacker,
    links: [],
    currentLink: null,
    reactions: [],
    priority: null,
    consecutivePasses: 0,
  };
}

export function createCombatLink(attack) {
  return {
    attack,
    attackPower: attack.power || 0,
    goAgain: Boolean(attack.goAgain),
    defenders: [],
    reactions: [],
    onHitDiscard: false,
  };
}

export function applyReactionEffect(link, rule) {
  if (rule.defense) link.defenders.push({ player: rule.player, card: rule.card, fromReaction: true });
  if (rule.attackPower) link.attackPower += rule.attackPower;
  if (rule.onHitDiscard) link.onHitDiscard = true;
}

export function passCombatPriority(chain, player) {
  if (chain.priority !== player) throw new Error(`${player} does not have priority.`);
  chain.consecutivePasses++;
  if (chain.consecutivePasses < 2) {
    chain.priority = player === 'you' ? 'npc' : 'you';
    return 'priority';
  }
  chain.consecutivePasses = 0;
  if (chain.reactions.length) {
    chain.priority = chain.attacker;
    return 'resolve-stack';
  }
  return 'damage';
}

export function calculateCombatDamage(link) {
  const defense = link.defenders.reduce((sum, entry) => sum + (entry.card.defense || 0), 0);
  return {
    attackPower: link.attackPower,
    defense,
    damage: Math.max(0, link.attackPower - defense),
  };
}

export function grantGoAgain(link, actionPoints) {
  return actionPoints + (link.goAgain ? 1 : 0);
}
